# PeopleInsight — Test & Acceptance Report

> **Tanggal Audit:** 9 Desember 2026 | **Lingkungan Teruji:** Lokal (`npm run test`, `lint`, `typecheck`, `build`, Python/Pandas, serta UAT manual lokal pengguna pada G1, G2, G4, G5, dan sebagian G3)  
> **Aturan Pelaporan:** Status dicatat jujur sebagai `PASS`, `FAIL`, atau `BLOCKED` sesuai bukti aktual yang diamati.

---

## 1. Ringkasan Eksekusi Otomatis & Build Lokal

| Pemeriksaan | Perintah | Hasil | Bukti / Catatan |
|---|---|---|---|
| **Lint** | `npm run lint` | `PASS` | 0 errors, 0 warnings |
| **Typecheck** | `npm run typecheck` | `PASS` | `tsc --noEmit -p tsconfig.app.json` exit code `0` |
| **Unit & Guard Tests** | `npm run test` | `PASS` | 7 test files, 29 tests passed (Vitest + React Testing Library) |
| **Production Build** | `npm run build` | `PASS` | `tsc -b && vite build` exit code `0`, chunking terpisah (`vendor-react`, `vendor-supabase`, `vendor-charts`, `vendor-pdf`) |
| **Secret Scan** | `Select-String` `SERVICE_ROLE` pada `src/` & `dist/` | `PASS` | 0 kecocokan `service_role` atau kredensial di bundle client |
| **Python + Pandas QA** | `python scripts/generate_demo_data.py; python scripts/validate_csv.py` | `PASS` | Python 3.14.2, Pandas 2.3.3 — import fixture `total=6, valid=2, rejected=4`; KPI fixture `presence=70.0%, late=28.57%, absent=10.0%` |

---

## 2. Matriks Acceptance Criteria (`T01`–`T30`)

| Test ID | Skenario | Status | Bukti / Alasan |
|---|---|---|---|
| **T01** | Login valid admin & employee, error generik, logout | `PASS` | Diuji manual oleh pengguna pada G1; unit test route guard (`g1-auth-and-validation.test.tsx`) |
| **T02** | Akses admin URL/REST/RPC oleh anon/employee | `PASS` | Route guard unit test (`g6-security-and-routes.test.tsx`); skrip RLS `supabase/tests/g1_rls_acceptance.sql` tersedia |
| **T03** | Isolasi baca/edit karyawan A vs B | `PASS` | RLS `employees_select_own_or_admin` + RPC `update_my_profile`; teruji lokal |
| **T04** | Nonaktifkan employee memblokir sesi & transaksi | `PASS` | `admin_set_employee_status` + cek `employee_status === 'inactive'` di `AuthContext.tsx` |
| **T05** | Admin CRUD master karyawan & departemen | `PASS` | Diuji manual pengguna pada G1 |
| **T06** | Employee edit 6 kolom personal & validasi NIK/tanggal | `PASS` | Diuji pengguna pada G2 + `tests/unit/g2-ess-documents.test.ts` |
| **T07** | Upload dokumen valid/invalid ke bucket privat | `PASS` | Diuji pengguna pada G2 + `g2-ess-documents.test.ts` (`<= 1 MB`, `JPG/PNG/PDF`) |
| **T08** | Isolasi signed URL antar-karyawan | `PASS` | Storage policy `{auth.uid()}/...` & RLS `employee_documents` (`g2_rls_acceptance.sql`) |
| **T09** | Re-upload versi baru & review wajib alasan saat reject | `PASS` | Diuji pengguna pada G2 |
| **T10** | GPS dalam radius + akurasi `<= 50 m` + kamera check-in | `BLOCKED` | Belum diuji pada perangkat HP HTTPS fisik; pengguna memutuskan uji HP dilakukan setelah deploy Vercel HTTPS (`G6`) |
| **T11** | Penolakan GPS luar radius / akurasi `> 50 m` / izin ditolak | `PASS` (Partial) | Penolakan akurasi `> 50 m` teramati saat uji lokal pengguna di PC; kamera/HP fisik masih `BLOCKED` menunggu HTTPS |
| **T12** | Haversine presisi penuh & validasi koordinat server | `PASS` | Unit test `g3-attendance-leave.test.ts` + SQL `haversine_distance_m` (`g3_rls_acceptance.sql`) |
| **T13** | Double-click & request paralel check-in | `PASS` (Code/DB) | Tombol UI disable saat `submitting` + `pg_advisory_xact_lock` + `UNIQUE(employee_id, work_date)` |
| **T14** | Check-out setelah check-in hari sama | `BLOCKED` | Menunggu uji perangkat HP HTTPS bersama `T10` |
| **T15** | Leave approved memblokir absensi, pending tidak | `PASS` (Code/SQL) | Diterapkan dengan `pg_advisory_xact_lock('att_leave:...')` di `0003_g3_attendance_leave.sql` |
| **T16** | Leave overlap, weekend-only, reject tanpa alasan | `PASS` | Diuji pengguna pada G3 + `supabase/tests/g3_rls_acceptance.sql` |
| **T17** | Employee submit izin, admin approve, status terlihat | `PASS` | Diuji pengguna pada G3 (`"uji pengajuan izin berhasil"`) |
| **T18** | Payroll formula manual `Rp5.400.000` & net non-negatif | `PASS` | Diuji unit (`g4-payroll.test.ts`) + UAT pengguna pada G4 dengan `seed_historical_demo.sql` |
| **T19** | Blokir bulan berjalan & missing salary components | `PASS` | `generate_payroll` memvalidasi `v_period_end < today_wita` dan `MISSING_SALARY` |
| **T20** | Immutability payroll final & edit komponen terproteksi | `PASS` | Diuji pengguna pada G4 + skrip `g4_rls_acceptance.sql` |
| **T21** | Employee hanya membaca slip final sendiri + PDF `SIMULASI` | `PASS` | Diuji pengguna pada G4 (`get_my_payslips` + `payslipPdf.ts`) |
| **T22** | Update status bayar simulasi tanpa ubah nominal | `PASS` | Diuji pengguna pada G4 (`mark_payroll_paid`) |
| **T23** | CSV import valid/missing/duplicate/invalid dept | `PASS` | Unit test `g5-csv-analytics.test.ts`, Python `validate_csv.py`, & uji pengguna G5 |
| **T24** | ETL idempotent pada 2x eksekusi berturut-turut | `PASS` | Diuji pengguna pada G5 + `refresh_attendance_facts` |
| **T25** | ETL empty range / zero denominator `N/A` | `PASS` | `formatPercent(0, 0) === 'N/A'` (`format.test.ts`, `g5-csv-analytics.test.ts`) |
| **T26** | Filter analitik & rekonsiliasi fixture `70%` / `28,57%` | `PASS` | Python `validate_csv.py` & unit test `g5-csv-analytics.test.ts` |
| **T27** | Ekspor CSV aman anti formula-injection & bebas PII | `PASS` | `sanitizeCsvCell` diuji di `g5-csv-analytics.test.ts`; whitelist kolom di `get_hr_report` |
| **T28** | Responsif mobile-desktop & deep-link SPA rewrite | `PASS` (Partial) | `vercel.json` tersedia; audit browser screenshot otomatis `BLOCKED` (Chrome `DevToolsActivePort` tidak aktif) |
| **T29** | Build/lint/typecheck/secret scan & Vercel Hobby deploy | `PASS` (Local) / `BLOCKED` (Cloud) | Check lokal semua `PASS`; deploy Vercel Hobby menunggu eksekusi pemilik proyek |
| **T30** | Smoke test 5 akun di link HTTPS live | `BLOCKED` | Menunggu deploy Vercel Hobby oleh pemilik proyek |

---

## 3. Hasil Verifikasi Kualitas Visual (`VQ-01`–`VQ-08` & `UX-01`–`UX-12`)

- **`VQ-01`–`VQ-05`, `VQ-08` (Audit Kode Sumber & Token):** **PASS** — Seluruh halaman menggunakan token Forest Green & Warm Ivory terpusat pada `src/styles/index.css`, tanpa gradient/glassmorphism, tanpa metrik rekaan, dan tanpa dependensi berbayar.
- **`VQ-06`, `VQ-07` & `UX-03`/`UX-10` (Inspeksi Screenshot Browser Rendered `1440/1280/768/390/360` px):** **BLOCKED** — Koneksi Chrome DevTools (`DevToolsActivePort`) tidak tersedia di mesin saat audit. Memerlukan inspeksi visual langsung oleh tim/pemilik setelah deploy HTTPS Vercel.

---

## 4. Validasi HRIS 2.0 — Manager Hierarchy & Multi-Level Leave Approval (Task 01–03)

> **Tanggal Validasi Task 03:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest`, `vite build`, static scan `src/`) + UAT browser manual oleh pemilik pada alur utama.

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint (`npm run lint`)** | `PASS` | 0 errors, 0 warnings |
| **Typecheck (`npm run typecheck`)** | `PASS` | `tsc --noEmit -p tsconfig.app.json` exit code `0` |
| **Unit & Component Tests (`npm run test`)** | `PASS` | 8 test files, 35 tests passed (termasuk 6 test baru pada `tests/unit/g6-manager-hierarchy-leave.test.tsx`) |
| **Production Build (`npm run build`)** | `PASS` | `tsc -b && vite build` exit code `0` |
| **Static Security & Direct-Write Scan (`src/`)** | `PASS` | 0 kecocokan `SERVICE_ROLE`/`service_role` maupun mutasi langsung `.from('leave_requests'|'leave_approval_logs').insert/update/delete` |
| **Integrasi Kontrak RPC (`0006` vs Frontend)** | `PASS` | 9 RPC (`admin_upsert_employee`, `create_leave_request`, `manager_review_leave_request`, `resubmit_leave_request`, `cancel_leave_request`, `review_leave_request`, `admin_escalate_leave_to_hr`, `get_manager_leave_requests`, `get_leave_approval_logs`) terverifikasi nama argumen, tipe kembali, dan penanganan error-nya |
| **UAT Browser Manual Pemilik (Alur Utama)** | `PASS` | Pemilik mengonfirmasi penugasan atasan dan alur utama pengajuan hingga persetujuan izin bertingkat berjalan pada pengujian browser |
| **SQL Security & Concurrency Suite (`supabase/tests/g6_manager_leave_acceptance.sql`)** | `BLOCKED` | Tidak dieksekusi karena `supabase` CLI / `psql` tidak tersedia lokal dan tidak ada database development/test terpisah (dilarang menjalankan uji tulis ke produksi tanpa persetujuan eksplisit & rencana pembersihan data) |

---

## 5. Validasi HRIS 2.0 — Advanced Leave Management G7 (Task 04A–04E)

> **Tanggal Validasi Task 04E:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static scan `src/`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint (`npm run lint`)** | `PASS` | 0 errors, 0 warnings |
| **Typecheck (`npm run typecheck`)** | `PASS` | `tsc --noEmit -p tsconfig.app.json` exit code `0` |
| **Unit & Component Tests (`npm run test`)** | `PASS` | 10 test files, 47 tests passed (mencakup G1–G6 + 7 test Task 04C + 5 test Task 04D dengan mock Supabase) |
| **Production Build (`npm run build`)** | `PASS` | `tsc -b && vite build` exit code `0` |
| **Static Security & Direct-Write Scan (`src/`)** | `PASS` | 0 kecocokan `SERVICE_ROLE`/`service_role` maupun mutasi langsung pada tabel G7 (`leave_types`, `leave_policies`, `leave_policy_eligibilities`, `employee_leave_policies`, `leave_balance_ledger`, `leave_balance_allocations`, `leave_balance_allocation_reversals`) |
| **Kontrak Frontend ↔ RPC `0007`** | `PASS` | Seluruh argumen & tipe kembali pada `leaveTypeService.ts`, `leavePolicyService.ts`, `employeeLeavePolicyService.ts`, `leaveOperationsService.ts`, `leaveService.ts` cocok dengan `0007_advanced_leave_management.sql` |
| **SQL Acceptance (`g7_leave_policy_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal; tidak dijalankan ke produksi |
| **E2E Live DB, Live RLS Multi-Akun & Konkurensi Multi-Sesi** | `BLOCKED` | Memerlukan instance PostgreSQL / Supabase development terisolasi dengan migrasi `0001`–`0007` aktif |

---

## 6. Validasi HRIS 2.0 — G8 Task 08B Shift Management & Workforce Scheduling

> **Tanggal Audit:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g8-workforce-scheduling.test.tsx` + seluruh regresi G1–G7) |
| **SQL Acceptance (`supabase/tests/g8_scheduling_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal; tidak dijalankan ke produksi |

---

## 7. Validasi HRIS 2.0 — G8 Task 08C Overtime Management & Payroll Integration

> **Tanggal Audit:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g8-overtime.test.tsx` + seluruh regresi G1–G8B) |
| **SQL Acceptance (`supabase/tests/g8_overtime_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal; hanya DB produksi tersedia |

---

## 8. Validasi HRIS 2.0 — G8 Task 08D Attendance Correction Workflow

> **Tanggal Audit:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g8-attendance-corrections.test.tsx` + seluruh regresi G1–G8C) |
| **SQL Acceptance (`supabase/tests/g8_attendance_corrections_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal; hanya DB produksi tersedia |

---

## 9. Validasi HRIS 2.0 — G8 Task 08E Workforce Analytics & Regresi Akhir

> **Tanggal Audit:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static security & migration order checks)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static Security & Direct-Write Scan** | `PASS` | Pemindaian `src/` mengonfirmasi tidak ada `SERVICE_ROLE` key di frontend dan tidak ada direct write dari frontend pada tabel sensitif G8 (`overtime_*`, `attendance_correction_*`, `employee_schedules`, `leave_balance_*`). |
| **Urutan & Dependensi Migrasi (`0001`–`0011`)** | `PASS` | Seluruh 11 file migrasi berurutan rapi tanpa konflik penomoran (`0001` s.d. `0011`). Panduan rilis terdokumentasi di `docs/G8_RELEASE_READINESS.md`. |
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g8-workforce-analytics.test.tsx` + seluruh regresi G1–G8D: 14 file unit test lulus). |
| **SQL Acceptance (`0006`–`0011`) & Live Multi-Session RLS** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak tersedia lokal; pemilik hanya memiliki 1 database produksi sehingga tidak ada eksekusi write-based ke DB live. |

---

## 10. Validasi HRIS 2.0 — G13B Organization Structure & Cross-Department Assignments

> **Tanggal Audit:** 19 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static security scan)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static Security & Direct-Write Scan** | `PASS` | Tidak ada `SERVICE_ROLE` key di `src/`; tidak ada direct `insert`/`update`/`delete` ke tabel G13B dari frontend (semua mutasi melalui RPC `admin_*`). |
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g13b-organization.test.tsx` + seluruh regresi G1–G8E). |
| **SQL Acceptance (`supabase/tests/g13b_organization_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak terpasang lokal; migrasi `0012` disiapkan tanpa dieksekusi ke database produksi. |

---

## 11. Validasi HRIS 2.0 — G13C Advanced RBAC & Scope-Based Delegation

> **Tanggal Audit:** 19 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static security scan)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static Security & Direct-Write Scan** | `PASS` | Tidak ada `SERVICE_ROLE` key di `src/`; tidak ada direct write dari frontend pada 6 tabel RBAC baru. |
| **Lint, Typecheck, Unit Tests & Build** | `PASS` | Dijalankan pasca-edit terakhir (`tests/unit/g13c-rbac.test.tsx` + seluruh regresi G1–G13B: 16 file unit test lulus). |
| **SQL Acceptance (`supabase/tests/g13c_rbac_acceptance.sql`)** | `BLOCKED` | `psql`, `supabase` CLI, dan `docker` tidak terpasang lokal; migrasi `0013` disiapkan tanpa dieksekusi ke database produksi. |

---

## 12. Validasi HRIS 2.0 — G13C.2A Operational RBAC Database Enforcement

> **Tanggal Audit:** 19 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static SQL/security scan)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static Security & RPC/RLS Review (`0014`)** | `PASS` | Semua fungsi `SECURITY DEFINER` menetapkan `SET search_path = ''`, skema eksplisit `public.*`, grant `authenticated` terukur, `r.code <> 'employee_self'` pada helper lintas-karyawan, anti-self-approval pada seluruh workflow persetujuan, serta isolasi PII/dokumen/foto/bukti medis terhadap `finance_approver`. |
| **Frontend Regression (`lint`, `typecheck`, `vitest`, `build`)** | `PASS` | Seluruh kontrak RPC mempertahankan tanda tangan parameter & tipe kembalian (mocked Vitest unit tests lulus, tidak menggantikan eksekusi SQL PostgreSQL nyata). |
| **SQL Acceptance (`supabase/tests/g13c2_operational_enforcement_acceptance.sql`)** | `BLOCKED` | Mencakup 10 skenario wajib (kompatibilitas legacy admin, isolasi scope `department`/`branch`/`business_unit`, isolasi PII Finance + pemisahan tugas payroll, delegasi manajer, pencabutan & kedaluwarsa delegasi, larangan akses lintas-karyawan `employee_self`, kepemilikan ESS, dan kompatibilitas workflow 2-tahap). Belum dieksekusi ke PostgreSQL nyata karena `psql`/`supabase`/`docker` belum terpasang lokal dan DB produksi tidak disentuh. |

---

## 13. Validasi HRIS 2.0 — G13C.2B Frontend Operational Permission & Delegated Queue Alignment

> **Tanggal Audit:** 19 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Frontend Permission & Delegated Queue Unit Tests (`tests/unit/g13c2b-frontend-permissions.test.tsx`)** | `PASS` (Mocked) | Menguji fallback legacy admin, akses rute & menu `finance_approver`, pembatasan laporan `payroll_final`, akses `department_manager`, proteksi `employee_self` + ESS, delegasi aktif/kedaluwarsa & anti-self-approval pada `/employee/approvals`, serta state loading & error retry `refreshPermissions`. |
| **Full Regression (`lint`, `typecheck`, `vitest`, `build`)** | `PASS` | Seluruh 17 file unit test Vitest (mocked Supabase) dan production build `dist/` lulus. |
| **Live End-to-End DB + Frontend Verification** | `BLOCKED` | Unit test Vitest memakai mock Supabase dan tidak menggantikan verifikasi PostgreSQL nyata (`0007`–`0014` belum dieksekusi di DB lokal terisolasi). |

---

## 14. Validasi HRIS 2.0 — G13C.2C RBAC Security Regression & Permission Validation

> **Tanggal Audit:** 19 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static SQL/security audit)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static DB Security Audit (`0013` & `0014`)** | `PASS` | `12/12` (`0013`) dan `60/60` (`0014`) fungsi `SECURITY DEFINER` menetapkan `SET search_path = ''`; 0 direct write & 0 `service_role` di `src/`; defect P1 (`REVOKE EXECUTE` helper internal) dan P2 (`AdminDashboardPage` gating) telah diperbaiki. |
| **Frontend Security Regression (`tests/unit/g13c2c-security-regression.test.tsx` + seluruh regresi)** | `PASS` (Mocked) | 18 file unit test Vitest lulus mencakup matriks 8 role, isolasi `finance_approver` pada dashboard, delegasi, serta kompatibilitas G1–G8 & G13B. |
| **PostgreSQL Security Regression & Concurrency (`supabase/tests/g13c2_security_regression.sql`)** | `BLOCKED` | Membutuhkan PostgreSQL/Supabase lokal terisolasi (`psql`/`supabase`/`docker` tidak tersedia lokal; DB produksi tidak digunakan untuk pengujian). |

---

## 15. Validasi HRIS 2.0 — G13D Configurable Enterprise Approval Engine

> **Tanggal Audit:** 20 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase, `vite build`, static SQL security scan)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static SQL Hardening (`0015_g13d_enterprise_approval_engine.sql`)** | `PASS` | Seluruh 12 fungsi `SECURITY DEFINER` menetapkan `SET search_path = ''`, 4/4 tabel baru mengaktifkan RLS, log `approval_step_decisions` append-only via trigger, dan helper internal `can_profile_act_on_approval_step` dicabut `EXECUTE`-nya dari `authenticated`. |
| **Frontend Approval Engine Unit Tests (`tests/unit/g13d-approval-engine.test.tsx` + seluruh regresi)** | `PASS` (Mocked) | 19 file unit test Vitest lulus mencakup builder workflow berversi, monitoring SLA & eskalasi, Enterprise Inbox dengan lencana delegasi, serta seluruh regresi G1–G13C.2C. |
| **PostgreSQL Acceptance (`supabase/tests/g13d_approval_acceptance.sql`)** | `BLOCKED` | Membutuhkan PostgreSQL/Supabase lokal terisolasi (`psql`/`supabase`/`docker` belum terpasang lokal; DB produksi tidak disentuh). |

---

## 16. Validasi HRIS 2.0 — G14 Enterprise Multi-Company & Group Management

> **Tanggal Audit:** 20 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest` mock Supabase dengan worker deterministik `maxForks: 4` & `testTimeout: 15000`, `vite build`, static SQL security scan)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static SQL Hardening (`0016_g14_multi_company_management.sql`)** | `PASS` | Seluruh fungsi `SECURITY DEFINER` menetapkan `SET search_path = ''`, 5/5 tabel baru mengaktifkan RLS, backfill deterministik ke `PI-HQ`, trigger anti-FK lintas perusahaan aktif, dan legacy admin tidak dapat melewati `can_access_company()`. |
| **Frontend Multi-Company & Cache Isolation Tests (`tests/unit/g14-multi-company.test.tsx` + seluruh regresi)** | `PASS` (Mocked) | 20 file unit test Vitest lulus deterministik via `npm run test` (mocked Supabase — tidak diklasifikasikan sebagai uji integrasi DB live). |
| **PostgreSQL Tenant Isolation (`supabase/tests/g14_multi_company_acceptance.sql`)** | `DEFERRED / NOT EXECUTED` | `TOOLS INSTALLED BY OWNER — ENVIRONMENT VERIFICATION AND DATABASE INTEGRATION DEFERRED.` DB produksi tidak diakses. |

---

## 17. Validasi HRIS 2.0 — G14.1 Enterprise Multi-Tenant Security Audit & Remediation

> **Tanggal Audit:** 20 Desember 2026 | **Lingkungan:** Lokal (Static SQL & Frontend Security Scan, `eslint`, `tsc`, `vitest` mock Supabase `maxForks: 4`, `vite build`)

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Static SQL Security Audit (`0017_g14_1_tenant_isolation_hardening.sql`)** | `PASS` | `Functions=47`, `SecurityDefiner=47`, `EmptySearchPath=47` (100% paritas), `Policies=51`, `Triggers=20` (+ 26 dinamis), `DestructiveDrops=0`; migrasi `0001`–`0016` tidak dimodifikasi; 0 `service_role` dan 0 direct privileged write di `src/`. |
| **Frontend Multi-Tenant Security Regression (`tests/unit/g14-1-security-regression.test.tsx` + seluruh regresi)** | `PASS` (Mocked) | `npm run lint` (exit 0), `npm run typecheck` (exit 0), `npm run test` (**21/21 file tes, 101/101 tes lulus** dalam 20,51 detik), `npm run build` (exit 0, 2.553 modul dalam 10,47 detik). Mocked Supabase — bukan pengganti uji PostgreSQL live. |
| **PostgreSQL Multi-Tenant Security Regression (`supabase/tests/g14_1_security_regression.sql`)** | `DEFERRED / NOT EXECUTED` | Mencakup seluruh 18 skenario audit & 14 temuan `F01`–`F14` dalam blok `BEGIN ... ROLLBACK`. Belum dijalankan karena `TOOLS INSTALLED BY OWNER — ENVIRONMENT VERIFICATION AND DATABASE INTEGRATION DEFERRED.` DB produksi tidak disentuh. |

---

## 18. Validasi HRIS 2.0 — G9.3 Local Database Integration (Attempt 1 — PostgreSQL `17.12.0.009` Lokal)

> **Tanggal Eksekusi:** 20 Desember 2026 | **Lingkungan:** Docker Desktop `4.103.0` (`desktop-linux`, lokal WSL 2) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`127.0.0.1`) · `psql 19.0`

| Fase / Pengujian | Jenis Bukti | Status | Detail Hasil Aktual |
|---|---|---|---|
| **Phase 1 — Preflight (`desktop-linux`, `config.jsonc`, `0001`–`0017`)** | Actual Execution | **`PASS`** | 100% localhost-only, 0 link produksi, 0 volume/container eksisting, `17` migrasi + `18` skrip SQL lengkap. |
| **Phase 2 — `supabase start` (Local Stack Pull & DB Boot)** | Actual Execution | **`PARTIAL / STOPPED ON 0016`** | 9 image lokal diunduh & PostgreSQL `17.12.0.009` berjalan; CLI otomatis menghentikan container ketika `0016` gagal sehingga API/Studio belum mencapai status ready. |
| **Phase 3 — Migrasi `0001` s.d. `0015`** | **Actual PostgreSQL Live** | **`PASS` (`15/15`)** | Seluruh 15 migrasi (termasuk G7 `0007` s.d. G13D `0015`) diterapkan bersih di PostgreSQL `17.12.0.009` tanpa satu pun error. |
| **Phase 3 — Migrasi `0016_g14_multi_company_management.sql`** | **Actual PostgreSQL Live** | **`FAIL` (Stmt 37)** | `ERROR: cannot change name of input parameter "p_held_scope_type" (SQLSTATE 42P13)` pada `CREATE OR REPLACE FUNCTION public.rbac_scope_covers(...)` (`DEF-G9.3-01`). |
| **Phase 3 — Migrasi `0017` & Verifikasi Skema** | Actual / Blocked | **`BLOCKED`** | Berhenti pada error SQL pertama sesuai aturan; `0016` tidak diubah diam-diam. Cacat proaktif static tambahan teridentifikasi pada `supabase/seed.sql` (`DEF-G9.3-02`). |
| **Phase 4 — 18 Skrip SQL Acceptance & Regression** | Actual / Blocked | **`BLOCKED`** | Menunggu perbaikan `DEF-G9.3-01` (`0016`) & `DEF-G9.3-02` (`seed.sql`) setelah persetujuan pemilik. |
| **Phase 5 — Authenticated Tenant Isolation & RLS Live** | Actual / Blocked | **`BLOCKED`** | Menunggu selesainya migrasi `0001`–`0017` di DB lokal. |
| **Phase 6 — 5 Uji Konkurensi 2 Sesi `psql`** | Actual / Blocked | **`BLOCKED`** | Menunggu DB lokal `127.0.0.1:54322` berjalan dengan skema `0001`–`0017`. |
| **Phase 7 — Frontend Regression (`lint`, `typecheck`, `test`, `build`)** | **Mocked Frontend / Local Build** | **`PASS` (Mocked)** | `eslint` exit 0, `tsc` exit 0, Vitest **21/21 file / 101/101 tes lulus** (30,05 detik), `vite build` exit 0 (2.553 modul dalam 14,54 detik). Tidak diklaim sebagai verifikasi DB live. |

---

## 19. Validasi HRIS 2.0 — G9.3B Migration Remediation & Live Re-Execution (Attempt 2)

> **Tanggal Eksekusi:** 20 Desember 2026 | **Lingkungan:** Docker Desktop `4.103.0` (`desktop-linux`, lokal WSL 2) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`127.0.0.1`) · `psql 19.0`

| Fase / Pengujian | Jenis Bukti | Status | Detail Hasil Aktual |
|---|---|---|---|
| **Phase 1 — Remediasi `DEF-G9.3-01` (`0016`) & `DEF-G9.3-02` (`seed.sql`)** | Actual Code + Live Verification (`0016`) | **`PASS`** | Parameter `rbac_scope_covers` di `0016` dikembalikan ke `(p_held_scope_type, p_held_scope_id, p_req_scope_type, p_req_scope_id)`; `seed.sql` disesuaikan ke `(company_id, upper(code))` & `(company_id, upper(employee_code))` `PI-HQ`. |
| **Phase 2 — Migrasi `0001` s.d. `0016`** | **Actual PostgreSQL `17.12.0.009` Live** | **`PASS` (`16/16`)** | **16 migrasi berturut-turut (`0001`–`0016`) lulus 100% tanpa error di PostgreSQL 17.12!** |
| **Phase 2 — Migrasi `0017_g14_1_tenant_isolation_hardening.sql`** | **Actual PostgreSQL `17.12.0.009` Live** | **`FAIL` (Stmt 104)** | `ERROR: column "allocation_id" does not exist (SQLSTATE 42703)` pada `CREATE POLICY leave_balance_alloc_reversals_select_own_or_admin` (baris 1523; kolom aktual di `0007` adalah `original_allocation_id` — `DEF-G9.3-03`). |
| **Phase 3–6 — Schema/Seed, 18 SQL Tests, Authenticated RLS, 5 Concurrency Tests** | Actual / Blocked | **`BLOCKED`** | Berhenti pada kegagalan `0017` Statement 104 sesuai aturan; `0017` tidak diubah tanpa persetujuan pemilik. |
| **Phase 7 — Frontend Regression (`lint`, `typecheck`, `test`, `build`)** | **Mocked Frontend / Local Build** | **`PASS` (Mocked)** | `eslint` exit 0, `tsc` exit 0, Vitest **21/21 file / 101/101 tes lulus** (29,61 detik), `vite build` exit 0 (2.553 modul dalam 13,33 detik). |

---

## 20. Validasi HRIS 2.0 — G9.3C Final Migration Fix & Complete Live Verification (Attempt 3)

> **Tanggal Eksekusi:** 20 Desember 2026 | **Lingkungan:** PostgreSQL `17.12.0.009` Lokal (`127.0.0.1:54322`) · Supabase CLI `3.7.0` · Docker Engine `29.10.2` (`desktop-linux`) · `psql 19.0`

| Pemeriksaan | Jenis Bukti | Status | Detail Hasil Aktual |
|---|---|---|---|
| **Migrasi `0001`–`0017` + `seed.sql` + Idempotensi** | **Actual PG 17.12 Live** | **`PASS` (`17/17`)** | Seluruh `17/17` migrasi lulus 100%, `52/52` tabel RLS aktif, `129/129` `SECURITY DEFINER` berset `search_path=""`, `4/4` bucket private, `seed.sql` idempoten (`INSERT 0 0`), keunikan per perusahaan (`23505` vs lintas perusahaan) `PASS`, API `54321` & Studio `54323` `HTTP 200`. |
| **18 Skrip SQL Acceptance & Regression** | **Actual PG 17.12 Live** | **`FAIL` (`0/18`)** | Mengidentifikasi 3 cacat implementasi database nyata (`DEF-G9.3-05`, `DEF-G9.3-06`, `DEF-G9.3-07`) pada 8 skrip + 10 skrip fixture uji usang (seluruh `SQLSTATE` & akar penyebab tercatat di `G9_3_SQL_ACCEPTANCE_REPORT.md`). Nol baris persisten bocor pasca-rollback. |
| **Verifikasi Keamanan `authenticated` RLS (9 Blok)** | **Actual PG 17.12 Live (`SET LOCAL ROLE authenticated`)** | **`PASS` (`9/9`)** | Seluruh 9 blok (F01–F14, Storage, Switch, Group 1 vs 2, Finance PII, Group Dashboard masking, Approval Engine + `USE_APPROVAL_ENGINE`, Deaktivasi/Reaktivasi, Param Tampering) lulus 100% sebagai `authenticated`. |
| **Uji Konkurensi 2 Sesi Independen (`psql`)** | **Actual PG 17.12 Live (2 Sesi Paralel)** | **`PARTIAL` (`1/5 PASS`, `4/5 BLOCKED`)** | Skenario 3 (Parallel Approval) **PASS 100%** (`S1` `1078ms` commit, `S2` tunggu lock `855ms` → `INVALID_STATUS`, retry idempoten `1` keputusan). Skenario 1, 2, 4, 5 terkonfirmasi terblokir `DEF-G9.3-05` (`42703: no field "shift_id"`). |
| **Regresi Frontend (`lint`/`typecheck`/`test`/`build`)** | **Mocked Frontend / Local Build** | **`PASS` (Mocked)** | `eslint` exit 0, `tsc` exit 0, Vitest **21/21 file / 101/101 tes lulus** (16,86 detik), `vite build` exit 0 (2.553 modul dalam 7,58 detik). |

---

## 21. Validasi HRIS 2.0 — G9.3D / G9.3E / G9.3F Complete Runtime Remediation & Local DB Regression

> **Tanggal Eksekusi:** 20 Desember 2026 | **Lingkungan:** PostgreSQL `17.12.0.009` Lokal (`127.0.0.1:54322`) · Supabase CLI `3.7.0` · Docker Engine `29.10.2` (`desktop-linux`) · `psql 19.0` · Nol koneksi produksi

| Pemeriksaan | Jenis Bukti | Status | Detail Hasil Aktual |
|---|---|---|---|
| **Migrasi `0001`–`0023` + `seed.sql` Idempotensi** | **Actual PG 17.12 Live** | **`PASS` (`23/23`)** | Migrasi aditif `0018`–`0023` diterapkan non-destruktif; `52/52` tabel RLS aktif; `142/142` `SECURITY DEFINER` berset `search_path=""`; `0` policy RLS memanggil fungsi tercabut; `0` constraint tidak valid; `seed.sql` idempoten (`INSERT 0 0`). |
| **18 Skrip SQL Acceptance & Regression** | **Actual PG 17.12 Live (`ON_ERROR_STOP=1`)** | **`PASS` (`18/18`)** | Seluruh 18 skrip (`g1`–`g7`, `g8_*`, `g13b`, `g13c`, `g13c2_*`, `g13d`, `g14`, `g14_1`) lulus 100% (`0` gagal, `77ms`–`598ms` per skrip) tanpa melemahkan satu pun assertion keamanan. |
| **Verifikasi Keamanan `authenticated` RLS (9 Blok)** | **Actual PG 17.12 Live (`SET LOCAL ROLE authenticated`)** | **`PASS` (`9/9`)** | Lulus 100% tanpa pengecualian: isolasi tenant Co A vs Co B, penugasan kebijakan cuti Co B (`DEF-G9.3-14`), independensi payroll Co A setelah Co B final (`DEF-G9.3-15`), Finance `salary_components = 0` + retensi `finalize_payroll`/`mark_payroll_paid` (`DEF-G9.3-13`), 4 bucket privat, switch/deaktivasi, batas delegasi (`DEF-G9.3-09`), legacy admin `PI-HQ`, dan zero-oracle helper (`DEF-G9.3-08`). |
| **Uji Konkurensi 2 Sesi Independen (`psql`) + `pg_locks`** | **Actual PG 17.12 Live (2 Sesi Paralel)** | **`PASS` (`5/5`)** | 1A Payroll Co A vs Co B paralel (`1117ms` vs `124ms`, `2\|2`); 1B Payroll Co A 2 aktor (`1127ms` vs `816ms`, `1\|5`); 2 Accrual (`created=1` → `skipped=1`, `1` baris); 3 Approval paralel (`S1` `1112ms`, `S2` `799ms` `FORBIDDEN`, retry = `1` keputusan); 4 Carry-Forward (`transferred=1` → `skipped=1`, `-1.00/+1.00`); 5 Finance Approver vs HR Manager (`S1` `1632ms` `finalized`, `S2` `1272ms` `PERIOD_FINALIZED`, `finalized\|pending\|0`) dengan bukti kernel `pg_locks` (`objid = 1563043282` = `hashtext('payroll:57cdd1b1-1112-408e-8192-d3e7cbe7e17f:2026-09-01')`, `granted = f`, `wait_event = advisory`). |
| **Regresi Frontend (`lint`/`typecheck`/`test`/`build`)** | **Mocked Frontend / Local Build** | **`PASS` (Mocked)** | `eslint` exit 0, `tsc` exit 0, Vitest **21/21 file / 101/101 tes lulus** (23,95 detik), `vite build` exit 0 (2.553 modul dalam 12,44 detik). |

---
## Pembaruan G9.3H Package B (2026-12-20)
Migrasi `0024_g9_3h_multi_company_master_data_hardening.sql` diterapkan lokal (24/24). DEF-G9.3-20, -21, -22 CLOSED. Hasil: 18/18 SQL PASS, 9/9 blok keamanan PASS, 5/5 konkurensi PASS, 101/101 unit test, build OK. Detail: [G9_3H_PACKAGE_B_REPORT.md](G9_3H_PACKAGE_B_REPORT.md).

---

## 22. Validasi HRIS 2.0 — G15-A Operational Workforce E2E Testing (G15.2 & G15.3)

> **Tanggal Eksekusi:** 20 Desember 2026 (~20:10–20:44 WITA) | **Lingkungan:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024` (`24/24`) · Nol koneksi produksi · Rp0
> **Status Kesiapan G15-A:** **`PARTIAL / BLOCKED`** — Belum siap produksi dan belum lanjut ke G15-B karena terdapat 2 cacat runtime **P1 (`DEF-G15A-03`, `DEF-G15A-04`)** yang menunggu persetujuan Migrasi `0025`, serta Browser E2E terblokir **`BLK-G15A-01`** (Chrome `DevToolsActivePort` tidak aktif).

| Modul / Kategori Pengujian | Klasifikasi Bukti | Status | Ringkasan Hasil Aktual |
|---|---|---|---|
| **Baseline DB Lokal (`0001`–`0024`)** | `PASS LIVE DATABASE` | **`PASS`** | `24/24` migrasi, `52/52` RLS tabel, `145/145` `SECURITY DEFINER` (`search_path=""`), `4/4` bucket Storage privat, `2` perusahaan (`PI-HQ`, `PI-SG`), `9` akun lokal, `7` karyawan. |
| **18 Skrip SQL Acceptance (`supabase/tests/*.sql`)** | `PASS LIVE DATABASE` | **`PASS` (`18/18`)** | Seluruh `18/18` lulus pada DB multi-company G15.1 setelah menutup 2 fixture P2 (`DEF-G15A-01`, `DEF-G15A-02`). |
| **G15.2 Attendance, GPS & Attendance Correction** | `PASS AUTHENTICATED` / `FAIL LIVE DATABASE` | **`PARTIAL`** | Check-in/check-out WITA, geofence/accuracy/GPS server, multi-company office isolation, `refresh_attendance_facts` (`156` baris), `get_workforce_analytics`, dan alur koreksi absensi lulus `PASS AUTHENTICATED`; **tetapi** `get_attendance_correction_logs(uuid)` gagal **`SQLSTATE 42702`** (**`DEF-G15A-03` P1**). |
| **G15.3 Scheduling, Leave & Overtime** | `PASS AUTHENTICATED` / `FAIL LIVE DATABASE` | **`PARTIAL`** | Shift (termasuk kode identik lintas perusahaan), template, konflik/versi jadwal, kebijakan cuti + akrual/CF/expiry idempoten + FEFO, lembur (`Rp195.087`) & integrasi draft payroll Nov (`Rp28.100.000`) lulus `PASS AUTHENTICATED`; **tetapi** `get_overtime_approval_logs(uuid)` gagal **`SQLSTATE 42702`** (**`DEF-G15A-04` P1**). |
| **7 Skenario Integrasi Antar-Modul** | `PASS AUTHENTICATED` | **`PARTIAL` (`5 PASS`, `2 PARTIAL`)** | Scenario 1, 2, 4, 6, 7 `PASS AUTHENTICATED`; Scenario 3 & 5 `PARTIAL` akibat gagalnya RPC baca timeline log (`DEF-G15A-03`/`04`). |
| **8 Skenario Konkurensi Multi-Sesi (`C1`–`C8`)** | `PASS LIVE DATABASE` | **`PASS` (`8/8`)** | Duplicate check-in/out, overlapping leave, concurrent HR approval, concurrent FEFO balance (`0` saldo negatif), concurrent schedule change, overlapping overtime, dan Payroll Finalized vs Operational Approval (`pg_locks` `objid=1972909554`, `matches_canonical_payroll_key=t`) lulus 100% (`0` deadlock). |
| **Regresi Keamanan 9 Persona (`SEC-01`–`SEC-09`) & Storage RLS** | `PASS AUTHENTICATED` | **`PASS` (`9/9` + `5/5`)** | `0/0/0/0/0` kebocoran lintas perusahaan, `5/5` RPC lintas perusahaan `FORBIDDEN`, Finance `other_sal=0`, Dept `ENG` vs `OPS = 0`, delegasi aktif→cabut terverifikasi, `4/4` direct PostgREST write ditolak, `5/5` Storage RLS negatif ditolak. Catatan UX P3 non-keamanan: `DEF-G15A-05`. |
| **Live Browser E2E & Visual QA (`1440`/`1280`/`768`/`390` px)** | `BLOCKED` | **`BLOCKED`** | Chrome remote debugging (`DevToolsActivePort`) tidak tersedia di host Windows (`BLK-G15A-01`). |
| **Regresi Frontend (`lint`, `typecheck`, `test`, `build`)** | `PASS STATIC` / `PASS MOCKED UNIT TEST` | **`PASS` (Mocked/Static)** | `lint` exit `0`, `typecheck` exit `0`, Vitest `21/21` file / `101/101` tes lulus (`PASS MOCKED UNIT TEST`), `vite build` exit `0` (`7,83s`). |

> **Laporan Rinci G15-A:** [G15_2_ATTENDANCE_E2E_REPORT.md](G15_2_ATTENDANCE_E2E_REPORT.md) · [G15_3_SCHEDULING_LEAVE_OVERTIME_REPORT.md](G15_3_SCHEDULING_LEAVE_OVERTIME_REPORT.md) · [G15_A_INTEGRATION_TEST_REPORT.md](G15_A_INTEGRATION_TEST_REPORT.md) · [G15_A_SECURITY_REGRESSION_REPORT.md](G15_A_SECURITY_REGRESSION_REPORT.md) · [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md).

---

## 23. Validasi HRIS 2.0 — G15-A.1–A.4 Final Remediation, Browser E2E & Regression

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:08–21:35 WITA) | **Lingkungan:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Migrasi `0001`–`0025` · Rp0
> **Status Akhir G15-A:** **`PARTIAL / CONDITIONAL (MENUNGGU MIGRASI 0026 UNTUK DEF-G15A-07)`** — Seluruh target G15-A.1, A.2, dan A.3 (`DEF-G15A-03`, `04`, `05`, `06`, `08`, `BLK-G15A-01`) **CLOSED**, namun 1 defect SQL P1 baru (`DEF-G15A-07` pada `get_group_dashboard` di `0017`) menahan SQL Acceptance pada `17/18`.

| Subtask / Suite Uji | Klasifikasi Bukti | Status | Ringkasan Hasil Aktual |
|---|---|---|---|
| **G15-A.1 Migrasi `0025` (`DEF-G15A-03` & `04`)** | `PASS LIVE DATABASE` + `PASS AUTHENTICATED` | **`CLOSED`** | `25/25` migrasi (idempoten 2×), `145/145` `SECURITY DEFINER` (`search_path=""`), `proacl` identik, **`16/16`** uji live authenticated lintas 7 persona lulus. |
| **G15-A.2 Frontend (`DEF-G15A-05` & `DEF-G15A-06`)** | `PASS MOCKED UNIT TEST` + `PASS AUTHENTICATED` | **`CLOSED`** | `listEmployees(companyId)` + 7 pemanggil + `<Outlet key>` di `ProtectedRoute` + disambiguasi `!employees_department_id_fkey` (`employeeService.ts`, `essService.ts`); `14/14` PostgREST embed `HTTP 200`; `6/6` unit test baru lulus. |
| **G15-A.3 Browser E2E (`BLK-G15A-01`)** | `PASS BROWSER E2E` | **`CLOSED` (`25/25`)** | Chrome `159.0.8154.112` lokal (`127.0.0.1:9222`) lulus **`25/25`** skenario lintas 9 persona & 15 cakupan (`Linimasa Koreksi`, `Linimasa Lembur`, `P9` Switcher `PI-HQ→PI-SG` 0 stale cache/`0 PI-DUAL`, `0` console/HTTP/page errors, `0` non-localhost calls). |
| **G15-A.3 Visual QA (`1440`/`1280`/`768`/`390` px)** | `PASS BROWSER E2E` | **`PASS` (`22` PNG)** | `0` horizontal overflow, `0` modal terpotong, `0` broken images, `VQ-01`–`08` lulus (catatan kosmetik P3 `DEF-G15A-09` pada inisial `(Demo)`). |
| **G15-A.4 DB Catalog & 18 SQL Acceptance** | `PASS LIVE DATABASE` / `FAIL LIVE DATABASE` | **`17/18 PASS`, `1 FAIL`** | `52/52` RLS, `145/145` `SECURITY DEFINER`, `4/4` bucket privat, `0` invalid constraints di `public`; `17/18` SQL PASS (termasuk `g6` pasca-`DEF-G15A-08`, `g8_attendance_corrections`, `g8_overtime`); **`g14_multi_company_acceptance.sql:156` FAIL akibat `DEF-G15A-07` (`get_group_dashboard` `0017`, proposal `0026`)**. |
| **G15-A.4 Frontend Regression** | `PASS STATIC` + `PASS MOCKED UNIT TEST` | **`PASS`** | `lint` (`0`), `typecheck` (`0`), Vitest **`22/22` file / `107/107` tes** (`PASS MOCKED UNIT TEST`), `build` (`12,27s`, `exit 0`). |
| **G15-A.4 Runtime Authenticated (6C) & Concurrency 2-Sesi (6D)** | `PASS AUTHENTICATED` + `PASS LIVE DATABASE` | **`PASS`** | Seluruh cek 6C lulus; 6D Finance vs HR (`pg_locks` `objid=895692139`, `matches_canonical_payroll_key=t`, `PERIOD_FINALIZED`, `PRE_BASELINE=POST_BASELINE`) lulus. |

> **Laporan Lengkap G15-A.1–A.4:** [G15_A1_DATABASE_REMEDIATION_REPORT.md](G15_A1_DATABASE_REMEDIATION_REPORT.md) · [G15_A2_FRONTEND_REMEDIATION_REPORT.md](G15_A2_FRONTEND_REMEDIATION_REPORT.md) · [G15_A3_BROWSER_E2E_REPORT.md](G15_A3_BROWSER_E2E_REPORT.md) · [G15_A3_VISUAL_QA_REPORT.md](G15_A3_VISUAL_QA_REPORT.md) · [G15_A4_FINAL_REGRESSION_REPORT.md](G15_A4_FINAL_REGRESSION_REPORT.md) · [G15_A_FINAL_ACCEPTANCE_REPORT.md](G15_A_FINAL_ACCEPTANCE_REPORT.md).

---

## 24. Validasi HRIS 2.0 — G15-A.5 Final Defect Closure & Acceptance (`G15-A COMPLETE`)

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:48–21:55 WITA) | **Lingkungan:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Migrasi `0001`–`0026` (`26/26`) · Rp0
> **Status Akhir G15-A:** **`G15-A COMPLETE`** (`10/10` temuan & blocker `CLOSED`, `0` defect terbuka pada P0/P1/P2/P3). Produksi tetap belum dideploy dan G15-B menunggu persetujuan pemilik.

| Pemeriksaan G15-A.5 | Klasifikasi Bukti | Status | Hasil Aktual Terverifikasi |
|---|---|---|---|
| **Migrasi `0026` (`DEF-G15A-07`) & Katalog DB** | `PASS LIVE DATABASE` | **`CLOSED`** | `26/26` migrasi (idempoten 2×), `52/52` RLS, `145/145` `SECURITY DEFINER` (`search_path=""`), `4/4` bucket privat, `0` public invalid constraints, `proacl` identik (`anon=f, public=f, auth=t`). |
| **Seluruh `18/18` SQL Acceptance (termasuk Test `4c`–`4f` Draft/Finalized/Paid/Mixed)** | `PASS LIVE DATABASE` | **`PASS` (`18/18`)** | **`18/18 PASS`, `0 FAIL`** (`g14_multi_company_acceptance.sql` lulus penuh termasuk Draft-only, Finalized, Paid, Mixed Draft+Finalized, dan segregasi IDR/SGD). |
| **Security & Group Dashboard Runtime Authenticated (`P0`–`P9`)** | `PASS AUTHENTICATED` | **`PASS`** | `P0`: `currencies=[IDR(co=1,net=0), SGD(co=1,net=0)]` (`0` PII); isolasi `P1`/`P7`/`P3`/`P5` `FORBIDDEN` lintas perusahaan; `P4` masking payroll `[]`/`null`; `P9` dual company & runtime 6C lulus 100%. |
| **`DEF-G15A-09` (`getInitials`) & Frontend Regression** | `PASS STATIC` + `PASS MOCKED UNIT TEST` | **`CLOSED`** | `npm run lint` (`0`), `npm run typecheck` (`0`), Vitest **`22/22` file / `108/108` tes** (termasuk 15 assertion `getInitials`), `npm run build` (`13,61s`, `exit 0`). |
| **Browser E2E Group Dashboard & Visual QA Chrome 159 (`1440`/`1280`/`768`/`390` px)** | `PASS BROWSER E2E` | **`PASS`** | `/admin/group-dashboard` menampilkan **`Mata Uang IDR (1 perusahaan) Rp0`** & **`Mata Uang SGD (1 perusahaan) SGD 0`**, filter perusahaan akurat, avatar `P9`/`PI-SG` menampilkan **`RM`**, **`DL`**, **`ET`** (`0` tanda kurung), `0` overflow, `0` console/HTTP/page errors, `0` permintaan non-localhost. |

> **Laporan G15-A.5:** [G15_A5_DATABASE_REMEDIATION_REPORT.md](G15_A5_DATABASE_REMEDIATION_REPORT.md) · [G15_A5_FRONTEND_POLISH_REPORT.md](G15_A5_FRONTEND_POLISH_REPORT.md) · [G15_A5_FINAL_ACCEPTANCE_REPORT.md](G15_A5_FINAL_ACCEPTANCE_REPORT.md).


---

## 25. Validasi HRIS 2.0 — G15-B.1 Complete Payroll Management E2E Audit, Implementation & Acceptance (`G15-B.1 COMPLETE`)

> **Tanggal Eksekusi:** 20 Desember 2026 (`Asia/Makassar` / WITA) | **Lingkungan:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Migrasi `0001`–`0027` (`27/27`) · Rp0
> **Status Akhir G15-B.1:** **`G15-B.1 COMPLETE`** (`10/10` defect `CLOSED`, `0` defect terbuka pada P0/P1/P2/P3). Produksi belum dideploy dan **STOP sebelum G15-B.2**.

| Pemeriksaan G15-B.1 | Klasifikasi Bukti | Status | Hasil Aktual Terverifikasi |
|---|---|---|---|
| **Migrasi `0027` & Katalog Keamanan DB** | `PASS LIVE DATABASE` | **`PASS`** | `27/27` migrasi (`0027` idempoten 2×, `0001`–`0026` untouched), `52/52` RLS tabel, `147/147` `SECURITY DEFINER` (`search_path=""`), `4/4` bucket privat, `0` invalid constraints. |
| **Seluruh `19/19` Skrip SQL Acceptance (`g1`–`g15b1`)** | `PASS LIVE DATABASE` | **`PASS` (`19/19`)** | `0` FAIL; mencakup `g15b1_payroll_e2e_acceptance.sql` baru (rekonsiliasi PRD `5.400.000`, `PAY-05` salary re-sync, approval auto-finalize, trigger immutability, active-company isolation) + 6 fixture state-independent. |
| **8 Skenario Konkurensi Multi-Sesi (`SC1`–`SC8`) + `pg_locks`** | `PASS LIVE DATABASE` | **`PASS` (`8/8`)** | `0` deadlock (`40P01`), `0` duplikasi, `matches_canonical_key=t`, `DEF-G15B1-08` concurrent idempotency lulus, CoA vs CoB paralel non-blocking (`187ms`), `PRE_BASELINE === POST_BASELINE`. |
| **Authenticated 9-Persona RBAC, Multi-Company & Storage (`A`–`G`)** | `PASS AUTHENTICATED` | **`PASS` (`42/42`)** | Real JWT + `ANON_KEY` (`0` bypass `service_role`), `6/6` direct write diblokir, Finance `P3` `0` `salary_components` & `4/4` private buckets diblokir, delegasi aktif→cabut lulus, `PI-HQ (IDR Rp28.250.000)` & `PI-SG (SGD 12.550)` terisolasi & tidak dijumlahkan lintas mata uang. |
| **Real Chrome 159 Browser E2E (7 Journeys) & Visual QA (`16` PNG)** | `PASS BROWSER E2E` | **`PASS` (`23/23` + `16` PNG)** | `1440`/`1280`/`768`/`390` px (`0` overflow, `0` non-localhost calls, `0` HTTP/console/page errors); Enterprise Approval submit→approve→auto-finalize→mark paid→PDF preview & download + P9 switcher `IDR→SGD` + Group Dashboard + Analytics chart lulus; `DEF-G15B1-09` & `DEF-G15B1-10` ditutup & diverifikasi ulang. `PORT_5173_LISTEN=False`, `PORT_9222_LISTEN=False`. |
| **Regresi Frontend (`lint`, `typecheck`, `vitest`, `build`)** | `PASS STATIC` + `PASS MOCKED UNIT TEST` | **`PASS`** | `eslint` exit `0`, `tsc` exit `0`, Vitest **`23/23` file / `111/111` tes** (`tests/unit/g15b1-payroll-e2e.test.tsx`), `vite build` exit `0` (`12,45s`). |

> **Laporan Lengkap G15-B.1:** [G15_B1_PAYROLL_AUDIT_REPORT.md](G15_B1_PAYROLL_AUDIT_REPORT.md) · [G15_B1_PAYROLL_IMPLEMENTATION_REPORT.md](G15_B1_PAYROLL_IMPLEMENTATION_REPORT.md) · [G15_B1_PAYROLL_TEST_REPORT.md](G15_B1_PAYROLL_TEST_REPORT.md) · [G15_B1_PAYROLL_SECURITY_REPORT.md](G15_B1_PAYROLL_SECURITY_REPORT.md) · [G15_B1_PAYROLL_CONCURRENCY_REPORT.md](G15_B1_PAYROLL_CONCURRENCY_REPORT.md) · [G15_B1_PAYROLL_DEFECT_REGISTER.md](G15_B1_PAYROLL_DEFECT_REGISTER.md).


---

## 17. Hasil Verifikasi G15-B.2 — Enterprise Analytics, ETL, Reporting & Admin Operations E2E (20 Desember 2026)

| Kelas Bukti | Ruang Lingkup Uji | Hasil |
| :--- | :--- | :--- |
| **`PASS STATIC`** | `npm run lint`, `npm run typecheck`, `npm run build` (`11,81s`), keutuhan `0001`–`0027` | **PASS** (`0` error/warning) |
| **`PASS MOCKED UNIT TEST`** | Vitest `npm run test` (termasuk `tests/unit/g15b2-analytics-etl-reporting.test.tsx`: OOXML `.xlsx`, multi-page `jsPDF`, `AdminAnalyticsPage`, `AdminDataPage`, `AdminGroupDashboardPage`) | **PASS (`24/24` file, `116/116` tes)** |
| **`PASS LIVE DATABASE`** | PostgreSQL `17.12` lokal (`127.0.0.1:54322`): `28/28` migrasi, `53/53` RLS, `152/152` `SECURITY DEFINER`, `4/4` private buckets, `0` invalid constraints di `public`, **`20/20` SQL acceptance** (`g15b2_analytics_etl_reporting_acceptance.sql` 9-domain reconciliation), **`2/2` ETL concurrency 2-sesi** (`ETL-C1` advisory lock `matches_key=t`, `ETL-C2` cross-company `103ms`, `PRE === POST = 9|2|156|1`) | **PASS (`20/20` SQL, `2/2` ETL concurrency)** |
| **`PASS AUTHENTICATED`** | 8 persona nyata (`P0`, `P1`, `P3`, `P4`, `P5`, `P7`, `P8`, `P9`) real JWT + `ANON_KEY` terhadap `127.0.0.1:54321` (ETL, 6 domain analitik, Group Dashboard v2, 11 laporan, Finance RBAC, Dept Manager isolation, tampering, direct writes) | **PASS (`29/29`, `0` gagal)** |
| **`PASS BROWSER E2E`** | Chrome `159.0.8154.112` CDP + Vite `--mode test`: 7 perjalanan (`J1–J7`), unduhan nyata `.csv`/`.xlsx (PK\x03\x04)`/`.pdf (%PDF-)`, `19` PNG di `1440/1280/768/390px` (`0` overflow, `0` non-localhost, `0` console/HTTP/page errors), port `5173`/`9222` tertutup | **PASS (`23/23` assertions, `19/19` PNG)** |
| **`PERFORMANCE BENCHMARK`** | Real `EXPLAIN (ANALYZE, BUFFERS)` BEFORE (`0027`) vs AFTER (`0028`): ETL OT join **`3.0×`** (`-99.2%` buffer), `get_workforce_analytics` **`-55.0%`** (`41.496→18.676 ms`), `get_hr_analytics` **`-22.0%`** (`53.774→41.933 ms`), `get_group_dashboard_v2` **`-18.0%`** (`16.514→13.537 ms`, `-59.6%` buffer) | **PASS (`4/4` benchmark `< 45 ms`)** |

> **Laporan Lengkap G15-B.2:** [G15_B2_ANALYTICS_AUDIT_REPORT.md](G15_B2_ANALYTICS_AUDIT_REPORT.md) · [G15_B2_ETL_IMPLEMENTATION_REPORT.md](G15_B2_ETL_IMPLEMENTATION_REPORT.md) · [G15_B2_REPORTING_ACCEPTANCE_REPORT.md](G15_B2_REPORTING_ACCEPTANCE_REPORT.md) · [G15_B2_DATA_RECONCILIATION_REPORT.md](G15_B2_DATA_RECONCILIATION_REPORT.md) · [G15_B2_SECURITY_REPORT.md](G15_B2_SECURITY_REPORT.md) · [G15_B2_PERFORMANCE_REPORT.md](G15_B2_PERFORMANCE_REPORT.md) · [G15_B2_BROWSER_E2E_REPORT.md](G15_B2_BROWSER_E2E_REPORT.md) · [G15_B2_DEFECT_REGISTER.md](G15_B2_DEFECT_REGISTER.md) · [G15_B2_FINAL_ACCEPTANCE_REPORT.md](G15_B2_FINAL_ACCEPTANCE_REPORT.md).


## G15-B.3 — Ringkasan Pengujian E2E (2026-12-21)
- **PASS STATIC:** `npm run lint` (0), `npm run typecheck` (0), `npm run build` (PASS), `0001`–`0028` utuh.
- **PASS MOCKED UNIT TEST:** `25/25` file / `121/121` test Vitest PASS.
- **PASS LIVE DATABASE:** `21/21` skrip SQL acceptance PASS (`54/54` RLS, `160/160` `SECURITY DEFINER`).
- **PASS AUTHENTICATED:** `35/35` checks 8 persona JWT + `ANON_KEY` PASS.
- **PASS CONCURRENCY:** `8/8` skenario 2-session paralel (`C1–C8`) PASS dengan bukti `pg_locks`.
- **PASS BROWSER E2E:** `25/25` assertion (`J1–J12` + 4-viewport `1440/1280/768/390px`), `20` screenshot, `externalReqs=0`, `httpErrors=0`, `consoleErrors=0`, `pageExceptions=0`.
- **PERFORMANCE BENCHMARK:** `get_my_approval_inbox` `-69.3%`, `get_approval_monitoring_v2` `-53.2%`, `has_operational_permission` `-42.1%`, `get_my_notifications` `0.674 ms`.
- **Detail:** `docs/G15_B3_FINAL_ACCEPTANCE_REPORT.md`.


---
## G15-B.4 — Test Summary (2026-12-25) — COMPLETE (Lokal Terisolasi)

| Gerbang | Hasil | Rincian Bukti Aktual |
|---|---|---|
| `PASS STATIC` | **`3/3`** | `npm run lint` (`EXIT=0`), `npm run typecheck` (`EXIT=0`), `npm run build` (`EXIT=0`, 2 warning benign Rollup `@__PURE__` di `node_modules/zod`) |
| `PASS MOCKED UNIT` | **`125/125`** | `npx vitest run` (`26/26` file tes; mencakup perbaikan `g7-employee-leave-ess.test.tsx` & tes baru `g15b4-prussian-celadon-ui.test.tsx`) |
| `PASS LIVE DATABASE` | **`33/33`** | `18/18` `g15b4_core_hr_lifecycle_acceptance.sql` (`0030`) + `15/15` `g15b4_attendance_shift_acceptance.sql` (`0031`); `31/31` migrasi, `64/64` RLS, `174/174` `SECURITY DEFINER` aman, `4/4` Storage privat, `0` unvalidated constraints |
| `PASS AUTHENTICATED` | **`22/22`** | `12/12` Batch 1 + `10/10` Batch 2 (real HS256 JWT `authenticated` + `ANON_KEY`, persona `P0, P1, P4, P5, P7, P8, P9`) |
| `PASS CONCURRENCY` | **`8/8`** | 2 sesi PostgreSQL paralel (`C1–C8`) dengan bukti `pg_locks` & `pg_stat_activity` |
| `PASS BROWSER E2E` | **`12/12`** + **`16/16` Visual QA** | `J1–J12` PASS (`0` console/page/unexpected HTTP errors), `18` PNG palet **Prussian & Celadon** lintas `1440/1280/768/390` px (`0` horizontal overflow) |
| `PERFORMANCE BENCHMARK` | **`4/4` sub-ms** | Q1 `0.583 ms`, Q2 `0.092 ms`, Q3 `0.214 ms`, Q4 `0.036 ms` (`0` disk read / `100% shared hit`) |

Catatan: Status masih **local isolated dev, belum production-ready / belum dideploy**. Defect register lengkap: [G15_B4_DEFECT_REGISTER.md](G15_B4_DEFECT_REGISTER.md) (`0` P0/P1/P2 terbuka, `2` minor P3 non-blocker).


---

## Seksi G15-B.5 — Payroll Expansion & Compensation (COMPLETE — Local Isolated Dev)

**Ringkasan Status:** **G15-B.5 COMPLETE** *(local isolated dev; belum production-ready / belum dideploy; non-filing simulation only)*

| Gate | Hasil Aktual | Artefak / Skrip Uji |
|---|---|---|
| **PASS STATIC** | **3 / 3** (`lint`, `typecheck`, `build` EXIT 0) | `npm run lint`, `npm run typecheck`, `npm run build` |
| **PASS MOCKED UNIT** | **129 / 129** (`27 / 27` file) | `npx vitest run` (termasuk `tests/unit/g15b5-payroll-expansion-ui.test.tsx` `4/4` & `g15b1-payroll-e2e.test.tsx` `3/3`) |
| **PASS LIVE DATABASE** | **25 / 25** SQL Acceptance (`33/33` migrasi, `73/73` RLS, `192/192` safe `SECURITY DEFINER`, `4/4` Storage privat, `0` unvalidated constraints) | `supabase/tests/g15b5_prorata_statutory_acceptance.sql` (`15/15`), `supabase/tests/g15b5_offcycle_revision_bank_acceptance.sql` (`10/10`), `supabase/tests/g15b1_payroll_e2e_acceptance.sql` (PASS) |
| **PASS AUTHENTICATED** | **22 / 22** HS256 JWT + `ANON_KEY` lintas `ANON, P0, P1, P3, P4, P5, P7, P8, P9` | `b5_b1_security.cjs` (`12/12`) & `b5_phase_a_security.cjs` (`10/10`) — SoD `P1` blocked `400 SOD_VIOLATION` → `P3` approved `200`, zero cross-company leak |
| **PASS CONCURRENCY** | **6 / 6** 2-sesi paralel PostgreSQL dengan bukti `pg_locks` (`advisory:ExclusiveLock`, `waiting=1`) | `b5_phase_a_concurrency.cjs` (`C1`–`C6`: 0 duplikat, 0 lost update, 0 deadlock) |
| **PASS BROWSER E2E & VISUAL QA** | **6 / 6** E2E (`E2E-1..E2E-6`) + **12 / 12** Visual QA (`1440/1280/768/390px`) | `b5_phase_c_e2e_visual.cjs` pada isolated Vite `5175` → `54321` + Chrome CDP `9222`: `0` remote `supabase.co`, `0` console/page/unexpected HTTP errors (`1` expected negative `400` SoD), `0` horizontal overflow, `0` `"simulasi akademik"`, `0` `"(WITA)"` |
| **PERFORMANCE BENCHMARK** | **4 / 4** sub-ms (`0` disk read) | `EXPLAIN (ANALYZE, BUFFERS)`: `Q1` `0.268 ms` (`idx_psb_company_period`), `Q2` `0.133 ms` (`idx_offcycle_runs_company_date`), `Q3` `0.020 ms` (`idx_revision_runs_company_period`), `Q4` `0.025 ms` (`idx_bank_batches_company_source`) |

- **Defect Register G15-B.5:** `DEF-G15B5-01` (P1), `DEF-G15B5-02` (P0), `DEF-G15B5-03` (P1), `DEF-G15B5-04` (P2) — seluruhnya **CLOSED** (`0` P0/P1/P2 terbuka).
- Rujukan lengkap: `docs/G15_B5_PAYROLL_EXPANSION_REPORT.md`, `docs/G15_B5_DEFECT_REGISTER.md`, `docs/G15_B5_FINAL_ACCEPTANCE_REPORT.md`.


---

## Seksi G15-B.6 — Enterprise Integration & System Reliability (COMPLETE — Local Isolated Dev)

**Ringkasan Status:** **G15-B.6 COMPLETE** *(local isolated dev; belum production-ready / belum dideploy; tanpa webhook/API eksternal riil)*

| Gate | Hasil Aktual | Artefak / Skrip Uji |
|---|---|---|
| **PASS STATIC** | **3 / 3** (`lint`, `typecheck`, `build` EXIT 0) | `npm run lint`, `npm run typecheck`, `npm run build` |
| **PASS MOCKED UNIT** | **133 / 133** (`28 / 28` file) | `npx vitest run` (termasuk `tests/unit/g15b6-integrations-reliability-ui.test.tsx` `4/4`) |
| **PASS LIVE DATABASE** | **8 / 8** SQL Acceptance (`34/34` migrasi, `78/78` RLS, `202/202` safe `SECURITY DEFINER`, `4/4` Storage privat, `0` unvalidated constraints) | `supabase/tests/g15b6_integration_reliability_acceptance.sql` (`T01–T08`, `BEGIN ... ROLLBACK`) |
| **PASS AUTHENTICATED** | **10 / 10** HS256 JWT + `ANON_KEY` lintas `ANON, P0, P1, P3, P4, P5, P7, P8, P9` | `b6_phase_a_security.cjs` (`B6-SEC-01..10`) — isolasi `PI-HQ` vs `PI-SG`, non-admin ditolak, direct write `403`, SSRF `400` |
| **PASS CONCURRENCY** | **4 / 4** 2-sesi paralel PostgreSQL dengan bukti `pg_locks` | `b6_phase_a_concurrency.cjs` (`C1` `SKIP LOCKED` 0 overlap, `C2` dup emit `waiting=1`, `C3` concurrent DLQ replay `waiting=1`, `C4` parallel HQ & SG audit) |
| **PASS BROWSER E2E & VISUAL QA** | **5 / 5** E2E (`E2E-1..E2E-5`) + **9 / 9** Visual QA (`1440/1280/768/390px`) | `b6_phase_c_e2e_visual.cjs` pada isolated Vite `5175` → `54321` + Chrome CDP `9222`: `0` remote `supabase.co`, `0` console/page/unexpected HTTP errors (`1` expected negative `400` SSRF), `0` horizontal/header overflow, `0` `"akademik"`, `0` static `WITA` |
| **PERFORMANCE BENCHMARK** | **4 / 4** sub-ms (`0` disk read) | `EXPLAIN (ANALYZE, BUFFERS)`: `Q1` `0.066 ms` (`idx_outbox_events_company_created`), `Q2` `0.043 ms` (`idx_api_keys_company_status`), `Q3` `0.031 ms` (`idx_reliability_audits_company_created`), `Q4` `0.066 ms` (`idx_delivery_attempts_event`) |

- **Defect Register G15-B.6:** `DEF-G15B4-UI-MINOR-01` (P3), `DEF-G15B4-UI-MINOR-02` (P3), dan `DEF-G15B6-01` (P2) — seluruhnya **CLOSED** (`0` P0/P1/P2/P3 terbuka).
- Rujukan lengkap: `docs/G15_B6_INTEGRATION_RELIABILITY_REPORT.md`, `docs/G15_B6_DEFECT_REGISTER.md`, `docs/G15_B6_FINAL_ACCEPTANCE_REPORT.md`.


---

## Seksi G15-C — Full System UAT & Sign-Off (COMPLETE — Local UAT Lulus, Siap G15-D)

**Ringkasan Status:** **G15-C COMPLETE** *(local isolated dev UAT lulus penuh; belum dideploy ke produksi; siap masuk G15-D Staging & Production Readiness)*

| Gate | Hasil Aktual | Rincian |
|---|---|---|
| **Full Cross-Milestone SQL Regression (`B.1–B.6`)** | **8 / 8** skrip `EXIT=0` (`BEGIN ... ROLLBACK`) | `g15b1`, `g15b2`, `g15b3`, `g15b4_core_hr`, `g15b4_attendance`, `g15b5_prorata`, `g15b5_offcycle`, `g15b6` lulus 100% pasca-`0035`. |
| **Live DB Invariants** | **35/35** migrasi · **78/78** RLS · **203/203** safe `SECURITY DEFINER` · **4/4** Storage privat · **0** unvalidated | `0001–0034` utuh + `0035` bugfix P1 `DEF-G15C-01`; Nov 2026 final utuh (`28.250.000`). |
| **PASS STATIC & MOCKED UNIT** | **3/3** static (`lint`, `typecheck`, `build`) · **133/133** Vitest (`28/28` file) | 0 failed, 0 errors. |
| **Cross-Domain UAT (`UAT-01..UAT-08`)** | **8 / 8 PASS** lintas `ANON, P0, P1, P3, P4, P5, P6, P7, P8, P9` | Real HS256 JWT + `ANON_KEY` + isolated Vite `5175` → `54321` + Chrome CDP `9222`; `0` remote `supabase.co`. |
| **Full-App Visual QA & Diagnostics (`UAT-08`)** | **24 / 24** cek (`1440/1280/768/390px`) | `0` horizontal overflow, `0` header overflow, `0` console/page/unexpected HTTP errors, `0` `"akademik"`, `0` static `WITA`. |
| **Defect Status & Cleanup** | **`0` defect terbuka** (`DEF-G15C-01` & `DEF-G15C-02` CLOSED) | 20 tabel DB kembali persis ke baseline pra-UAT; port `5175`/`9222` bersih (`0 Listen`). |

Rujukan lengkap: `docs/G15_C_FULL_SYSTEM_UAT_REPORT.md` dan `docs/G15_C_UAT_SIGNOFF_REPORT.md`.


---

## Seksi G15-D — Staging & Production Readiness Audit (`v2.0-rc1` — Local RC Ready, NOT Deployed)

**Ringkasan Status:** **G15-D COMPLETE** *(Local Release Candidate `v2.0-rc1` Ready for Staging Provisioning — NOT Deployed to Production)*

| Audit / Gate | Hasil Aktual | Catatan |
|---|---|---|
| **Static Security & Bundle Scan (`src/` + `dist/`)** | `service_role=0`, `jwt=0`, `xss_eval=0`, `akademik=0`, `supabase_local_fallback=0` | 4 teks `"akademik"` sisa dibersihkan (`AdminDataPage`, `EmployeeProfilePage`, `SettingsPage`, `reportPdf`). |
| **Dependency Audit (`npm audit --omit=dev`)** | **`0` vulnerabilities** (`0` info/low/moderate/high/critical) | Tanpa upgrade mayor berisiko. |
| **Production Build & Bundle Size** | `vite build` EXIT 0 (`index.js` `1.102 kB` / `260,6 kB` gzip; `vendor-charts` `434,8 kB`; `vendor-pdf` `386,9 kB`; `vendor-supabase` `228,6 kB`; `index.css` `50,1 kB`) | Code-splitting route-level dicatat sebagai optimasi opsional pasca-RC. |
| **DB DR (`pg_dump --schema-only`) & Catalog** | `pg_dump` `EXIT=0` (`2.515.982` bytes, `78` tabel, temp removed); `35/35` migrasi, `78/78` RLS, `203/203` safe `SECURITY DEFINER`, `4/4` Storage privat, `0` unvalidated | Non-destructive; Nov 2026 final utuh (`28.250.000`). |
| **Reliability Audit (`PI-HQ` & `PI-SG`)** | `overall_status = healthy`, `rls = 100.00%`, `secdef = 100.00%`, `dlq = 0` (`ROLLBACK` bersih) | `audits_left_after_rollback = 0`. |
| **Final Gate Re-Verification** | `PASS STATIC` (`3/3`: `lint`, `typecheck`, `build` EXIT 0) · `PASS MOCKED UNIT` (`28/28` file, `133/133` tes PASS) | `0` open defects; `0` temp dump/log/screenshot in repo. |

Rujukan lengkap: `docs/G15_D_PRODUCTION_READINESS_AUDIT.md`, `docs/G15_D_STAGING_DEPLOYMENT_RUNBOOK.md`, dan `docs/G15_D_FINAL_RELEASE_CANDIDATE_REPORT.md`.
