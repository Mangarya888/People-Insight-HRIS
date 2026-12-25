# PeopleInsight — Project Progress Tracker

> **Terakhir Diperbarui:** 9 Desember 2026 | **Gate Aktif:** G6 (Release, Hardening, Deployment & Academic Docs)  
> **Status Legend:** `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `COMPLETED`  
> **Aturan Pelaporan:** Fitur atau gate hanya boleh ditandai `COMPLETED` setelah acceptance criteria, unit/SQL/E2E tests, build/lint/typecheck, dan visual quality checks yang relevan diverifikasi dengan bukti aktual.

---

## Ringkasan Status per Gate

| Gate | Nama Gate | Status | Ringkasan Pencapaian | Prasyarat / Blocker |
|---|---|---|---|---|
| **G0** | Planning & High-Fidelity UI Prototype | `COMPLETED` | Disetujui pengguna (`"g0 disetujui lanjutkan g1"`). | — |
| **G1** | Project Foundation, Auth, Master & RLS | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"sudah berhasil lanjut"`). | — |
| **G2** | Employee Self-Service & Documents | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"g2 sudah berhasil"`). | — |
| **G3** | Smart Attendance & Leave Management | `IN PROGRESS` | Pengajuan/persetujuan izin + pengaturan kantor berhasil diuji; tombol koordinat perangkat ditambahkan. | UAT fisik check-in/out HP via HTTPS (`T10`, `T14`) menunggu deploy Vercel HTTPS. |
| **G4** | Simple Payroll & PDF Payslip | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"lanjut kan testing sudah berhasil"`). | — |
| **G5** | Data Engineering, Analytics & Reports | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"oke aman semua lanjut"`). | — |
| **G6** | Hardening, QA, Deploy & Academic Docs | `IN PROGRESS` | Code hardening (`0` lint warnings, split chunks, dead code removed), 29/29 unit tests, secret scan `PASS`, Python/Pandas `PASS`, serta `README.md`, `ERD.md`, `DEPLOYMENT.md`, `TEST_REPORT.md`, `ACADEMIC_OUTLINE.md` selesai. | Deploy Vercel Hobby (`T29`), UAT 5 akun & HP HTTPS (`T10`, `T14`, `T30`), serta inspeksi screenshot browser (`VQ-06`/`VQ-07`) menunggu eksekusi pemilik proyek di cloud/HTTPS. |

---

## Ringkasan Verifikasi Akhir (9 Des 2026)

- **`npm run lint`:** **PASS** (0 errors, 0 warnings).
- **`npm run typecheck`:** **PASS** (exit code `0`).
- **`npm run test`:** **PASS** (`7` test files, `29` tests passed).
- **`npm run build`:** **PASS** (exit code `0`, bundle vendor terpisah).
- **Secret scan (`src/` & `dist/`):** **PASS** (0 temuan `SERVICE_ROLE` / `service_role`).
- **`python scripts/validate_csv.py`:** **PASS** (`total=6, valid=2, rejected=4`; `presence=70.0%, late=28.57%, absent=10.0%`).
- **Cloud Deploy & HP UAT (`T10`, `T14`, `T29` cloud, `T30`, `VQ-06`/`VQ-07`):** **BLOCKED** — menunggu push ke GitHub personal pemilik, deploy Vercel Hobby (`docs/DEPLOYMENT.md`), dan pengujian perangkat HTTPS nyata.

---

## HRIS 2.0 — Task 01, Task 02 & Task 03: Manager Hierarchy & Multi-Level Leave Approval

- **Task 01 (Database & Backend):** `COMPLETED` (migration `0006_manager_hierarchy_leave_approval.sql` telah diterapkan ke database Supabase).
- **Task 02 (Frontend Integration):** `COMPLETED` (kode UI & unit tests selesai, dan pemilik telah mengonfirmasi UAT browser manual berhasil pada alur utama hierarki manajer dan persetujuan izin bertingkat).
  - **File dimodifikasi/dibuat:** `src/types/domain.ts`, `src/features/employees/employeeSchemas.ts`, `src/features/employees/employeeService.ts`, `src/features/employees/AdminEmployeesPage.tsx`, `src/features/leaves/leaveService.ts`, `src/features/leaves/ApprovalTimeline.tsx`, `src/features/leaves/EmployeeLeavesPage.tsx`, `src/features/leaves/AdminLeavesPage.tsx`, `tests/unit/g6-manager-hierarchy-leave.test.tsx`.
  - **Fungsionalitas selesai:** Pemilih atasan langsung pada master karyawan, pemetaan 6 status izin, linimasa persetujuan (`get_leave_approval_logs`), revisi & kirim ulang (`resubmit_leave_request`), tab `Persetujuan Tim` (`get_manager_leave_requests`, `manager_review_leave_request`), pemisahan antrean HR (`Menunggu HR` vs `Menunggu Atasan / Revisi`), serta eskalasi HR (`admin_escalate_leave_to_hr`).
- **Task 03 (Integration, Security & Regression Validation):** `COMPLETED` (validasi integrasi RPC frontend-backend, regresi G1–G5, secret/direct-write scan, serta `lint`/`typecheck`/`test` 8 file 35 test/`build` lulus).
  - **Status Verifikasi Live DB / Keamanan:** `g6_manager_leave_acceptance.sql` berstatus `BLOCKED` pada sesi ini karena tidak ada database development/testing terpisah (`supabase` CLI / `psql` tidak terpasang lokal dan pengujian tulis dilarang dijalankan langsung ke produksi tanpa persetujuan eksplisit & rencana pembersihan data).
  - **Keterbatasan:** Pengujian RLS lintas-pengguna terotomatisasi pada DB dev terpisah dan audit screenshot visual otomatis (`VQ-06`/`VQ-07`) masih menunggu lingkungan uji yang sesuai.

## HRIS 2.0 — Task 04A & Task 04B: Advanced Leave Policy & Entitlement

- **Task 04A (Architecture & Consistency Design):** `COMPLETED` (disetujui pemilik).
- **Task 04B (Database & Backend Implementation):** `IN PROGRESS` (migration `0007_advanced_leave_management.sql` dan `supabase/tests/g7_leave_policy_acceptance.sql` telah diperkeras; menunggu eksekusi SQL dev & penerapan ke Supabase).
- **Task 04C (HR Leave Administration Frontend):** `COMPLETED` (UI administrasi HR terhubung dengan kontrak RPC migrasi 0007, lulus `lint`/`typecheck`/`test`/`build`; menunggu migrasi 0007 diterapkan untuk UAT live).
  - **File dibuat/diperbarui:** `src/lib/errors.ts`, `src/types/domain.ts`, `src/features/leaves/leavePolicySchemas.ts`, `src/features/leaves/leaveTypeService.ts`, `src/features/leaves/leavePolicyService.ts`, `src/features/leaves/employeeLeavePolicyService.ts`, `src/features/leaves/leaveOperationsService.ts`, `src/features/leaves/leaveService.ts`, `src/features/leaves/AdminLeaveManagementPage.tsx`, `src/features/leaves/AdminLeavesPage.tsx`, `src/features/leaves/components/*`, `src/app/router.tsx`, `src/app/layouts/AppShell.tsx`, `tests/unit/g7-hr-leave-admin.test.tsx`.
  - **Fitur menunggu deployment migrasi 0007:** Eksekusi live atas `admin_upsert_leave_type`, `admin_upsert_leave_policy`, `admin_assign_employee_leave_policy`, `admin_run_leave_accrual`, `admin_run_leave_carry_forward`, `admin_expire_leave_balances`, `admin_adjust_leave_balance`, `admin_reverse_leave_deduction`, `admin_attach_leave_policy_snapshot`, dan `get_employee_leave_ledger`.
- **Task 04D (Employee Leave Self-Service Dashboard):** `COMPLETED` (ringkasan saldo, rincian hak & kebijakan, riwayat transaksi buku besar, serta pengajuan izin dinamis terintegrasi di `EmployeeLeavesPage.tsx`; menunggu migrasi 0007 diterapkan untuk UAT live).
  - **File dibuat/diperbarui:** `src/features/leaves/components/EmployeeBalanceDashboard.tsx`, `src/features/leaves/components/EmployeeLedgerHistory.tsx`, `src/features/leaves/EmployeeLeavesPage.tsx`, `src/features/leaves/leaveService.ts`, `src/features/leaves/employeeLeavePolicyService.ts`, `src/types/domain.ts`, `tests/unit/g7-employee-leave-ess.test.tsx`.
- **Task 04E (Advanced Leave Integration & Regression):** `COMPLETED` untuk validasi statis, kontrak frontend–RPC, dan regresi lokal (`npm run lint`, `typecheck`, `test` 10 file / 47 test, `build` lulus); `BLOCKED` untuk eksekusi SQL acceptance (`g7_leave_policy_acceptance.sql`), uji RLS live, E2E live, dan uji konkurensi multi-sesi karena `psql`/`supabase`/`docker` tidak tersedia lokal dan tidak ada database development/test terpisah.

## HRIS 2.0 — G8 Advanced Workforce Management

- **Task 08A (Architecture & Gap Analysis):** `COMPLETED` (disetujui pemilik).
- **Task 08B (Shift Management & Workforce Scheduling):** `IN PROGRESS` (migrasi `0008_g8_shifts_scheduling.sql`, skrip uji `supabase/tests/g8_scheduling_acceptance.sql`, UI HR `/admin/workforce-scheduling`, integrasi jadwal pada `EmployeeAttendancePage.tsx`, serta unit tests selesai dibuat; menunggu eksekusi SQL dev dan penerapan migrasi `0007` & `0008` oleh pemilik).
  - **Status SQL Acceptance Tests (`g8_scheduling_acceptance.sql`):** `BLOCKED` (`psql`/`supabase`/`docker` tidak tersedia lokal).
- **Task 08C (Advanced Overtime Management & Payroll Integration):** `IN PROGRESS` (migrasi `0009_g8_overtime.sql`, `supabase/tests/g8_overtime_acceptance.sql`, `/admin/overtime`, `/employee/overtime`, tampilan `overtime_auto` di `AdminPayrollPage.tsx`, serta unit tests selesai dibuat; menunggu penerapan paket migrasi G7+G8 setelah seluruh G8 siap).
  - **Status SQL Acceptance Tests (`g8_overtime_acceptance.sql`):** `BLOCKED` (`psql`/`supabase`/`docker` tidak tersedia lokal; hanya DB produksi tersedia).
- **Task 08D (Attendance Correction Workflow):** `IN PROGRESS` (migrasi `0010_g8_attendance_corrections.sql`, `supabase/tests/g8_attendance_corrections_acceptance.sql`, `/admin/attendance-corrections`, `/employee/attendance-corrections`, serta unit tests selesai dibuat; menunggu penerapan paket migrasi setelah G8 selesai).
  - **Status SQL Acceptance Tests (`g8_attendance_corrections_acceptance.sql`):** `BLOCKED` (`psql`/`supabase`/`docker` tidak tersedia lokal; hanya DB produksi tersedia).
- **Task 08E (Workforce Analytics, Final G8 Integration & Regression):** `COMPLETED` untuk implementasi kode & validasi statis/unit lokal (`0011_g8_workforce_analytics.sql`, `supabase/tests/g8_workforce_analytics_acceptance.sql`, `/admin/workforce-analytics`, komponen analitik Recharts, `docs/G8_RELEASE_READINESS.md`, unit tests `g8-workforce-analytics.test.tsx`, `lint`/`typecheck`/`test`/`build` lulus); `BLOCKED` untuk eksekusi SQL acceptance & pengujian RLS multi-sesi live karena hanya DB produksi tersedia dan migrasi `0007`–`0011` belum diterapkan.

## HRIS 2.0 — G9 Database Integration & Release Preparation

- **Status Lingkungan G9:** `TOOLS INSTALLED BY OWNER — ENVIRONMENT VERIFICATION AND DATABASE INTEGRATION DEFERRED.`
- **Task 09A (Development Environment Readiness):** `COMPLETED` (inspeksi alat Windows 11, evaluasi opsi nol-biaya dan rekomendasi Opsi A Local Supabase, audit migrasi `0001`–`0011`, rencana uji `G9_TEST_EXECUTION_PLAN.md`, dan skrip aman lokal `scripts/dev-db-verify.ps1`).

## HRIS 2.0 — G13 Enterprise Foundation

- **Task G13A (Enterprise HRIS Architecture Blueprint):** `COMPLETED` (`DESIGN ONLY` — disusun `ENTERPRISE_ARCHITECTURE_BLUEPRINT.md`, `ENTERPRISE_DATA_MODEL.md`, `ENTERPRISE_RBAC_MATRIX.md`, `ENTERPRISE_APPROVAL_DESIGN.md`, dan `ENTERPRISE_IMPLEMENTATION_ROADMAP.md`; G9–G12 database integration tetap ditangguhkan dan tidak ada migrasi/kode produksi yang diubah).
- **Task G13B (Organization Structure & Cross-Department Assignments):** `COMPLETED` di tingkat kode & validasi statis/unit (`0012_g13b_organization_structure.sql`, `supabase/tests/g13b_organization_acceptance.sql`, `/admin/organization`, komponen UI A–H, unit test `tests/unit/g13b-organization.test.tsx`, `G13B_IMPLEMENTATION_NOTES.md`, `lint`/`typecheck`/`test`/`build` lulus); `BLOCKED` untuk eksekusi SQL acceptance live karena belum ada database lokal terisolasi dan database produksi tidak disentuh.
- **Task G13C (Advanced RBAC & Scope-Based Delegation):** `COMPLETED` di tingkat kode & validasi statis/unit (`0013_g13c_advanced_rbac.sql`, `supabase/tests/g13c_rbac_acceptance.sql`, integrasi `get_my_permissions()` & `usePermission`, `/admin/access-control`, unit test `tests/unit/g13c-rbac.test.tsx`, `G13C_IMPLEMENTATION_NOTES.md`, `lint`/`typecheck`/`test`/`build` lulus); `BLOCKED` untuk eksekusi SQL acceptance live karena belum ada database lokal terisolasi dan database produksi tidak disentuh.
- **Task G13C.1 (RBAC Enforcement & Operational Integration Review):** `COMPLETED` (`AUDIT ONLY` — inventaris RPC operasional modul 1–8, pemetaan permission/scope, strategi isolasi PII Finance & delegasi manajer terdokumentasi di `docs/G13C1_RBAC_ENFORCEMENT_AUDIT.md`).
- **Task G13C.2A (Operational RBAC Database Enforcement):** `COMPLETED` di tingkat kode & validasi statis/unit (`supabase/migrations/0014_g13c_operational_enforcement.sql`, `supabase/tests/g13c2_operational_enforcement_acceptance.sql`, `docs/G13C2A_IMPLEMENTATION_NOTES.md`, pembaruan `ERD.md`/`TEST_REPORT.md`/`PRD_PeopleInsight.md`, serta regresi `lint`/`typecheck`/`test`/`build` lulus); `BLOCKED` untuk eksekusi PostgreSQL acceptance live (`0007`–`0014`) hingga lingkungan Supabase/PostgreSQL lokal terisolasi tersedia. Penyelarasan rute/UI frontend ditangguhkan ke **G13C.2B**.
- **Task G13C.2B (Frontend Operational Permission & Delegated Queue Alignment):** `COMPLETED` di tingkat kode & unit test lokal (`AuthContext`/`useAuth`/`usePermission`/`ProtectedRoute`/`AppShell`/`router.tsx` sadar permission, integrasi `usePermission()` pada seluruh modul operasional + pengalaman ter-scope `finance_approver`, antrean persetujuan delegasi terpadu `/employee/approvals`, `tests/unit/g13c2b-frontend-permissions.test.tsx`, `docs/G13C2B_IMPLEMENTATION_NOTES.md`, serta `lint`/`typecheck`/`test`/`build` lulus); pengujian integrasi live terhadap DB PostgreSQL tetap `BLOCKED` hingga lingkungan lokal tersedia.
- **Task G13C.2C (RBAC Security Regression & Permission Validation):** `COMPLETED` di tingkat audit statis, perbaikan 2 temuan terverifikasi (1 P1 revoke `EXECUTE` helper internal di `0014` + 1 P2 gating query/CTA `AdminDashboardPage`), pembuatan `supabase/tests/g13c2_security_regression.sql`, `tests/unit/g13c2c-security-regression.test.tsx`, dan `docs/G13C2C_SECURITY_REGRESSION_REPORT.md` (regresi `lint`/`typecheck`/`test`/`build` lulus); eksekusi PostgreSQL live & uji konkurensi 2-sesi tetap `BLOCKED` (menunggu lingkungan lokal terisolasi).
- **Task G13D (Configurable Enterprise Approval Engine):** `COMPLETED` di tingkat kode & validasi statis/unit (`supabase/migrations/0015_g13d_enterprise_approval_engine.sql`, `supabase/tests/g13d_approval_acceptance.sql`, `/admin/approval-workflows`, `/admin/approval-monitoring`, integrasi Enterprise Inbox di `/employee/approvals`, `tests/unit/g13d-approval-engine.test.tsx`, `docs/G13D_IMPLEMENTATION_NOTES.md`, serta `lint`/`typecheck`/`test`/`build` lulus); eksekusi SQL acceptance live (`0007`–`0015`) tetap `BLOCKED` hingga lingkungan PostgreSQL/Supabase lokal terisolasi tersedia.
- **Task G14 (Enterprise Multi-Company & Group Management):** `COMPLETED` di tingkat source code & unit test lokal (`supabase/migrations/0016_g14_multi_company_management.sql`, `supabase/tests/g14_multi_company_acceptance.sql`, `Company Switcher` tervalidasi server + isolasi cache di `AppShell`/`AuthContext`, `/admin/companies`, `/admin/group-dashboard`, `tests/unit/g14-multi-company.test.tsx`, `docs/G14_IMPLEMENTATION_NOTES.md`, `docs/G14_TENANT_ISOLATION_MATRIX.md`, `docs/G14_MIGRATION_STRATEGY.md`, konfigurasi deterministik Vitest di `vite.config.ts`, serta `lint`/`typecheck`/`test`/`build` lulus); verifikasi lingkungan lokal & eksekusi SQL live `0007`–`0016` ditangguhkan sesuai keputusan pemilik.
- **Task G14.1 (Enterprise Multi-Tenant Security Audit, Remediation & Regression — Phases 1–5):** `COMPLETED` di tingkat source code, pemeriksaan statis & unit test lokal (`supabase/migrations/0017_g14_1_tenant_isolation_hardening.sql` menutup seluruh 14 temuan `F01`–`F14` tanpa mengubah `0001`–`0016`, perbaikan frontend `usePermission.ts`/`AuthContext.tsx`/`ProtectedRoute.tsx`/`AppShell.tsx`/`AdminCompaniesPage.tsx`/`AdminGroupDashboardPage.tsx`/`domain.ts`, skrip regresi PostgreSQL `supabase/tests/g14_1_security_regression.sql`, suite Vitest `tests/unit/g14-1-security-regression.test.tsx`, 21/21 file dan 101/101 tes lulus, `lint`/`typecheck`/`build` exit 0, serta 6 laporan lengkap `docs/G14_1_*.md`); verifikasi eksekusi PostgreSQL live `0001`–`0017` tetap `DEFERRED / NOT EXECUTED` menunggu otorisasi pemilik pada tahap integrasi G9 lokal.
- **Task G9.1–G9.3 (Local Supabase Setup & Live Database Integration Attempt 1):** `PARTIAL / BLOCKED AT MIGRATION 0016` — Docker Desktop `4.103.0` (Engine `29.10.2`, konteks lokal `desktop-linux`), Supabase CLI `3.7.0`, `psql 19.0`, dan `supabase/config.jsonc` (100% localhost-only) aktif dan terverifikasi. **Eksekusi Live PostgreSQL `17.12.0.009`:** migrasi **`0001`–`0015` (15/17 migrasi) LULUS 100% tanpa error**; migrasi **`0016_g14_multi_company_management.sql` GAGAL pada Statement 37 (`SQLSTATE 42P13`: `cannot change name of input parameter "p_held_scope_type"` pada `public.rbac_scope_covers`)**. Sesuai aturan berhenti pada error pertama & larangan menulis ulang migrasi tanpa pelaporan, `0017` dan Phase 4–6 (`18` skrip SQL, uji keamanan authenticated, uji konkurensi 2 sesi) berstatus `BLOCKED`. Regresi frontend Phase 7 lulus (`lint`/`typecheck`/`build` exit 0, `21/21` file / `101/101` tes Vitest mocked lulus). Seluruh 5 laporan `docs/G9_3_*.md` selesai; menunggu persetujuan pemilik untuk perbaikan minimal `DEF-G9.3-01` (`0016`) & `DEF-G9.3-02` (`seed.sql`).
- **Task G9.3B (Migration Remediation & Live Re-Execution Attempt 2):** `PARTIAL / 16/17 PASS LIVE — BLOCKED AT MIGRATION 0017 STMT 104` — Perbaikan yang disetujui pemilik (`DEF-G9.3-01` pada `0016` dan `DEF-G9.3-02` pada `seed.sql`) telah diterapkan; **`0001`–`0016` (`16/17` migrasi) kini LULUS 100% secara live di PostgreSQL `17.12.0.009`!** Migrasi **`0017_g14_1_tenant_isolation_hardening.sql` berhenti pada Statement 104 (`SQLSTATE 42703`: `column "allocation_id" does not exist` pada `leave_balance_allocation_reversals`, nama kolom sebenarnya `original_allocation_id` — `DEF-G9.3-03`)**. Sesuai aturan berhenti pada kegagalan migrasi baru & tanpa modifikasi migrasi tanpa izin, `0017` tidak diubah sepihak dan Phase 3–6 tetap `BLOCKED`. Phase 7 lulus (`lint`/`typecheck`/`build` exit 0, `21/21` file / `101/101` tes Vitest mocked lulus dalam 29,61 detik). `docs/G9_3B_REMEDIATION_REPORT.md` & pembaruan laporan selesai; menunggu persetujuan perbaikan 1 baris `DEF-G9.3-03`.
- **Task G9.3C (Final Migration Fix & Complete Live Verification Attempt 3):** `17/17 MIGRATIONS + SEED + 9/9 AUTHENTICATED RLS + CONCURRENCY S3 PASS — 3 RUNTIME DEFECTS FOUND FOR G9.3D` — Perbaikan `DEF-G9.3-03` (`original_allocation_id`) membuat **`17/17` migrasi (`0001`–`0017`) + `seed.sql` (idempoten) LULUS 100% live** pada PostgreSQL `17.12.0.009` (`52/52` tabel RLS aktif, `129/129` `SECURITY DEFINER` berset `search_path=""`, `4/4` bucket Storage private, 9 container lokal sehat). Seluruh **`9/9` blok keamanan `authenticated` RLS** lulus 100%, dan **Skenario 3 konkurensi 2 sesi `psql`** lulus 100% live (`S1` commit `1078ms`, `S2` menunggu lock `855ms` → `INVALID_STATUS`). Eksekusi `18` skrip SQL acceptance mengungkap **3 cacat runtime nyata** (`DEF-G9.3-05`: trigger multi-tabel `0017` crash `42703` pada 8 tabel termasuk `payroll_records` & `employee_leave_policies`; `DEF-G9.3-06`: 13 RPC `0014` masih cek `'global'`; `DEF-G9.3-07`: `handle_new_user()` belum membuat default membership `PI-HQ`) + **10 fixture uji usang**. Regresi frontend lulus (`21/21` file, `101/101` tes dalam 16,86 detik, `lint`/`typecheck`/`build` exit 0). Menunggu persetujuan pemilik untuk G9.3D (migrasi aditif `0018` + perbaikan 10 fixture uji).
- **Tasks G9.3D → G9.3E → G9.3F (Runtime Defect Remediation & Complete Local DB Verification):** `LOCAL INTEGRATION VERIFIED (23/23 MIGRATIONS, 18/18 SQL, 9/9 SECURITY, 5/5 CONCURRENCY, 101/101 FRONTEND)` — Menerapkan migrasi aditif lokal `0018`–`0023` tanpa mengubah `0001`–`0017`, menutup seluruh 15 cacat P0/P1 (`DEF-G9.3-01`–`03`, `05`–`16`), termasuk pemecahan 10 trigger per tabel (`0018`), company-scoped master-data RPC (`0018`), helper anti-oracle `is_current_user_super_admin()` & fail-closed membership sync (`0019`–`0020`), perbaikan SQL PG 17 pada `get_my_leave_balances`, `internal_upsert_employee_schedule`, dan `get_workforce_analytics` (`0019`, `0021`), pengetatan RLS `salary_components` untuk Finance + urutan trigger `trg_01_*_sync_company` (`0022`), serta filter `company_id` `PERIOD_FINALIZED` pada 6 RPC & kunci advisory kanonik `payroll:<company_id>:<month_start>` (`0023`). Terverifikasi live di PostgreSQL `17.12.0.009` (`127.0.0.1:54322`): **`23/23` migrasi PASS**, **`52/52` tabel RLS aktif**, **`142/142` `SECURITY DEFINER` (`search_path=""`)**, **`0` policy RLS memanggil fungsi tercabut**, **`0` constraint tidak valid**, **`seed.sql` idempoten**, **`18/18` skrip SQL acceptance PASS**, **`9/9` blok keamanan `authenticated` PASS**, **`5/5` konkurensi 2-sesi PASS** (Scenario 5 memakai 2 aktor berbeda Finance Approver vs HR Manager dengan bukti kernel `pg_locks` `objid = 1563043282` = `hashtext('payroll:57cdd1b1-1112-408e-8192-d3e7cbe7e17f:2026-09-01')`), dan regresi frontend (`lint`/`typecheck`/`build` exit 0, Vitest `21/21` file / `101/101` tes dalam `23,95s`, build `12,44s`). Lihat `docs/G9_3F_FINAL_REMEDIATION_REPORT.md`. *(Catatan: Belum dideploy ke produksi; kesiapan produksi tetap mensyaratkan backup produksi, uji staging cloud, dan UAT 5 akun browser nyata.)*

---
## Pembaruan G9.3H Package B (2026-12-20)
Migrasi `0024_g9_3h_multi_company_master_data_hardening.sql` diterapkan lokal (24/24). DEF-G9.3-20, -21, -22 CLOSED. Hasil: 18/18 SQL PASS, 9/9 blok keamanan PASS, 5/5 konkurensi PASS, 101/101 unit test, build OK. Detail: [G9_3H_PACKAGE_B_REPORT.md](G9_3H_PACKAGE_B_REPORT.md).

---
## Pembaruan G15 Preparation & Dokumentasi Akhir (2026-12-20)
- **Task 1 (G9_3_REMAINING_DEFECTS.md):** Seluruh 22/22 cacat (DEF-G9.3-01 s.d. DEF-G9.3-22, termasuk DEF-G9.3-04 dan DEF-G9.3-17 s.d. DEF-G9.3-22) & FIXTURE-01..06 ditutup secara individual (  cacat terbuka) dengan temuan historis dan bukti remediasi lengkap.
- **Task 2 (G9_3_CONCURRENCY_TEST_REPORT.md & G9_3H_PACKAGE_B_REPORT.md):** Bukti kunci advisory payroll kanonik direkonsiliasi — Run G9.3F ( 023) terverifikasi langsung (company_id = 57cdd1b1-1112-408e-8192-d3e7cbe7e17f, 2026-09-01, hashtext = 1563043282, objid = 1563043282, matches = t), sedangkan pencocokan hash pasca- 024 ditandai REQUIRES CONTROLLED LOCAL RERUN (akar masalah: bug perbandingan signed int4 vs unsigned oid pada observer harness & company_id terpotong log).
- **Task 3 (Dokumen Perencanaan G15 E2E):** Dibuat docs/G15_E2E_TEST_PLAN.md, docs/G15_TEST_CASE_MATRIX.md (50 kasus uji pada 10 modul), docs/G15_TEST_DATA_STRATEGY.md, dan docs/G15_UAT_PERSONA_MATRIX.md.
- **Status:** Menunggu review & persetujuan pemilik sebelum menyalakan Docker Desktop / Supabase lokal untuk eksekusi G15. Tidak ada migrasi  025, tidak menyentuh produksi, biaya Rp0.

---
## Pembaruan G15.0 — Controlled Local Readiness Audit (2026-12-20)
- **Phase A (Environment):** PASS (Docker 29.10.2 desktop-linux, WSL 2, Supabase CLI 3.7.0, psql 19.0, 9/9 container lokal sehat, linked_project = null).
- **Phase B & E (DB Integrity & Security Read-Only):** PASS (24/24 migrasi  001– 024, 52/52 RLS & policy, 145/145 SECURITY DEFINER search_path="", 184/184 FK valid, 485/485 constraint valid, 4/4 bucket Storage privat,   policy memanggil helper tercabut).
- **Phase C (Scenario 5 Concurrency Rerun):** BLOCKED — DB lokal bersih (  uth.users,   payroll_periods,   ttendance_correction_requests); berhenti meminta persetujuan pemilik sebelum membuat data uji lokal.
- **Phase D (Regression & Readiness):** lint=0, 	ypecheck=0, Vitest 21/21 / 101/101 (mocked), uild=0; 18/18 SQL BEGIN...ROLLBACK lengkap (NOT TESTED di G15.0 read-only); aset SAMPLE Storage belum ada di disk.
- Laporan lengkap: [G15_0_LOCAL_READINESS_REPORT.md](G15_0_LOCAL_READINESS_REPORT.md).

---
## Pembaruan G15.0 Phase C & G15.1 Local E2E Provisioning (2026-12-20)
- **G15.0 Phase C (Controlled Concurrency Rerun):** **PASS LIVE** pada PostgreSQL 17.12 ( 001– 024) — company_id = 251acb6e-6986-489c-890a-da430ef75d73, month_start = 2026-09-01, hashtext = 1972909554 (classid = 0, objid = 1972909554), **matches_canonical_payroll_key = t** untuk S1 (Finance Approver inalized) & S2 (HR Manager ERROR: PERIOD_FINALIZED); pembersihan bedah sandbox lulus (PRE_BASELINE = POST_BASELINE, tanpa db reset). Laporan: [G15_0_PHASE_C_CONCURRENCY_REPORT.md](G15_0_PHASE_C_CONCURRENCY_REPORT.md).
- **G15.1 (Local E2E Provisioning):** **PASS LIVE** — seed_historical_demo.sql 2× idempoten (PI-HQ: 1 kantor, 4 gaji Nov-eligible = Rp28.100.000, 80 absensi G8), 9/9 akun lokal terprovision (5 PRD + 4 ekstensi P0/P7/P8/P9), GRP-E2E & PI-SG aktif dengan 3 system leave_types auto-seed ( 024), 5 berkas SAMPLE (PDF/PNG/JPEG) diunggah via JWT nyata ke 4 bucket Storage privat (6 objek, 5/5 uji negatif RLS ditolak). Laporan: [G15_1_E2E_PROVISIONING_REPORT.md](G15_1_E2E_PROVISIONING_REPORT.md).
- **Status:** Menunggu persetujuan pemilik untuk memulai G15.2.


---
## Pembaruan G15-A — Operational Workforce E2E Testing: G15.2 & G15.3 (2026-12-20)
- **Status Kesiapan G15-A:** **`PARTIAL / BLOCKED`** — Belum siap produksi dan **STOP sebelum G15-B**.
- **Baseline & SQL Live (`PASS LIVE DATABASE`):** `24/24` migrasi (`0001`–`0024`), `52/52` RLS tabel, `145/145` `SECURITY DEFINER` (`search_path=""`), `18/18` skrip SQL acceptance lulus pada DB multi-company lokal (`PI-HQ` + `PI-SG`) setelah perbaikan 2 fixture P2 (`DEF-G15A-01`, `DEF-G15A-02`).
- **Live Authenticated E2E (`PASS AUTHENTICATED` / `PARTIAL`):** Seluruh 9 persona (`P0`–`P9`) diuji via JWT nyata tanpa `service_role` bypass untuk G15.2 (check-in/out WITA, GPS/geofence server, koreksi absensi, `refresh_attendance_facts`, `get_workforce_analytics`) dan G15.3 (shift/template/konflik jadwal, kebijakan cuti/akrual/FEFO/CF/expiry, lembur `Rp195.087`, draft payroll Nov `Rp28.100.000`). **Temuan P1 Terbuka:** `DEF-G15A-03` (`get_attendance_correction_logs`) dan `DEF-G15A-04` (`get_overtime_approval_logs`) gagal `SQLSTATE 42702` (`column reference "id" is ambiguous`); proposal Migrasi `0025` disiapkan di [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md) dan **belum dibuat** menunggu persetujuan pemilik. Catatan UX P3 non-keamanan: `DEF-G15A-05` (`listEmployees()`).
- **Konkurensi & Keamanan Live:** `8/8` konkurensi multi-sesi (`C1`–`C8`) `PASS LIVE DATABASE` (`0` deadlock); `9/9` blok keamanan (`SEC-01`–`SEC-09`) + `5/5` Storage RLS negatif `PASS AUTHENTICATED`.
- **Browser E2E & Frontend Static/Mocked:** Browser E2E/Visual QA **`BLOCKED`** (`BLK-G15A-01`: Chrome `DevToolsActivePort` tidak aktif). `npm run lint` (`0`), `typecheck` (`0`), `test` (`21/21` file / `101/101` `PASS MOCKED UNIT TEST`), `build` (`0`).
- **Laporan G15-A:** [G15_2_ATTENDANCE_E2E_REPORT.md](G15_2_ATTENDANCE_E2E_REPORT.md), [G15_3_SCHEDULING_LEAVE_OVERTIME_REPORT.md](G15_3_SCHEDULING_LEAVE_OVERTIME_REPORT.md), [G15_A_INTEGRATION_TEST_REPORT.md](G15_A_INTEGRATION_TEST_REPORT.md), [G15_A_SECURITY_REGRESSION_REPORT.md](G15_A_SECURITY_REGRESSION_REPORT.md), [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md).


---
## Pembaruan G15-A.1–A.4 — Final Remediation, Browser E2E & Acceptance (2026-12-20)
- **Status Akhir G15-A:** **`PARTIAL / CONDITIONAL`** — Target G15-A.1, A.2, dan A.3 **100% CLOSED**, namun belum dinyatakan FULL COMPLETE maupun siap produksi karena temuan 1 bug SQL P1 baru **`DEF-G15A-07`** pada `get_group_dashboard` (`0017`) yang menunggu persetujuan Migrasi `0026`. **STOP sebelum G15-B.**
- **G15-A.1 (`CLOSED`):** Migrasi aditif `0025_g15a_fix_approval_log_rpc_ambiguity.sql` diterapkan lokal (`25/25` migrasi, idempoten 2×, `145/145` `SECURITY DEFINER`, `proacl` identik) menutup `DEF-G15A-03` & `DEF-G15A-04` (`16/16 PASS AUTHENTICATED`).
- **G15-A.2 (`CLOSED`):** `listEmployees(companyId)` + 7 halaman pemanggil + `<Outlet key>` di `ProtectedRoute.tsx` menutup `DEF-G15A-05`; disambiguasi `!employees_department_id_fkey` pada `employeeService.ts` & `essService.ts` menutup `DEF-G15A-06` (`14/14` PostgREST embed `HTTP 200`); `tests/unit/g15a2-employee-company-isolation.test.tsx` (`6/6` baru → `22/22` file / `107/107` tes Vitest lulus, `lint`/`typecheck`/`build` exit `0`).
- **G15-A.3 (`CLOSED`):** `BLK-G15A-01` tertutup menggunakan Chrome `159.0.8154.112` lokal (`127.0.0.1:9222`, profil uji terpisah) terhadap Vite lokal (`127.0.0.1:5173` → `127.0.0.1:54321`, sudah dihentikan bersih). **`25/25 PASS BROWSER E2E`** lintas 9 persona + **`22` PNG Visual QA** lintas `1440`/`1280`/`768`/`390` px (`0` overflow, `0` modal terpotong, `0` error konsol/HTTP/halaman, `0` non-localhost calls; catatan kosmetik P3 `DEF-G15A-09`).
- **G15-A.4 (`PARTIAL`):** DB catalog `52/52` RLS / `145/145` `SECURITY DEFINER` / `4/4` bucket privat / `0` public invalid constraints; Runtime 6C `PASS AUTHENTICATED`; Concurrency 6D 2-sesi `PASS LIVE DATABASE` (`pg_locks` `objid=895692139`, `matches_canonical_payroll_key=t`, `PRE_BASELINE=POST_BASELINE`); SQL Acceptance **`17/18 PASS`** (pasca-fix fixture `DEF-G15A-08` di `g6`) & **`1/18 FAIL`** pada `g14_multi_company_acceptance.sql:156` akibat `DEF-G15A-07` (proposal Migrasi `0026` di [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md), belum dibuat).
- **Laporan Baru:** [G15_A1_DATABASE_REMEDIATION_REPORT.md](G15_A1_DATABASE_REMEDIATION_REPORT.md), [G15_A2_FRONTEND_REMEDIATION_REPORT.md](G15_A2_FRONTEND_REMEDIATION_REPORT.md), [G15_A3_BROWSER_E2E_REPORT.md](G15_A3_BROWSER_E2E_REPORT.md), [G15_A3_VISUAL_QA_REPORT.md](G15_A3_VISUAL_QA_REPORT.md), [G15_A4_FINAL_REGRESSION_REPORT.md](G15_A4_FINAL_REGRESSION_REPORT.md), [G15_A_FINAL_ACCEPTANCE_REPORT.md](G15_A_FINAL_ACCEPTANCE_REPORT.md).


---
## Pembaruan G15-A.5 — Final Defect Closure & Acceptance (2026-12-20) — G15-A COMPLETE
- **Status Akhir Gerbang G15-A:** **`G15-A COMPLETE`** (`10/10` defect & blocker `CLOSED`, **`0` defect terbuka** pada P0/P1/P2/P3). Produksi tetap belum dideploy dan **STOP sebelum G15-B**.
- **DEF-G15A-07 (`CLOSED`):** Migrasi aditif `0026_g15a_fix_group_dashboard_draft_payroll_currency.sql` diterapkan lokal (`26/26` migrasi, idempoten 2×, `52/52` RLS, `145/145` `SECURITY DEFINER`, `proacl` identik). **`18/18` SQL acceptance PASS** (`0` FAIL, termasuk Test `4c`–`4f` Draft/Finalized/Paid/Mixed & segregasi IDR/SGD di `g14_multi_company_acceptance.sql`); seluruh uji authenticated Group Dashboard (`P0`–`P9`, `0` PII, masking `P4`, isolasi `P1`/`P7`/`P3`/`P5`) lulus.
- **DEF-G15A-09 (`CLOSED`):** Normalisasi `getInitials()` di `src/lib/format.ts` + 15 assertion unit test baru di `tests/unit/format.test.ts` (`lint` 0, `typecheck` 0, **`22/22` file / `108/108` tes Vitest**, `build` 13,61s).
- **Browser E2E & Visual QA Chrome `159.0.8154.112`:** Group Dashboard menampilkan **`Mata Uang IDR (1 perusahaan) Rp0`** & **`Mata Uang SGD (1 perusahaan) SGD 0`**, filter perusahaan akurat, avatar `P9`/`PI-SG` menampilkan **`RM`**, **`DL`**, **`ET`** (`0` overflow, `0` console/HTTP/page errors, `0` permintaan non-localhost). Vite (`5173`) dan Chrome (`9222`) sudah dihentikan bersih.
- **Laporan Baru:** [G15_A5_DATABASE_REMEDIATION_REPORT.md](G15_A5_DATABASE_REMEDIATION_REPORT.md), [G15_A5_FRONTEND_POLISH_REPORT.md](G15_A5_FRONTEND_POLISH_REPORT.md), [G15_A5_FINAL_ACCEPTANCE_REPORT.md](G15_A5_FINAL_ACCEPTANCE_REPORT.md).


---
## Pembaruan G15-B.1 — Complete Payroll Management E2E Audit, Implementation & Acceptance (2026-12-20) — G15-B.1 COMPLETE
- **Status Akhir Gerbang G15-B.1:** **`G15-B.1 COMPLETE`** (`10/10` defect `DEF-G15B1-01` s.d. `DEF-G15B1-10` **`CLOSED`**, **`0` defect terbuka** pada P0/P1/P2/P3). Produksi tetap belum dideploy, DB produksi tidak tersentuh, anggaran `Rp0`, dan **STOP sebelum G15-B.2**.
- **Database (`0027` — `PASS LIVE DATABASE`):** Migrasi aditif `0027_g15b1_payroll_integrity_and_approval_hardening.sql` diterapkan 2× idempoten (`27/27` migrasi, `52/52` RLS tabel, `147/147` `SECURITY DEFINER` berset `search_path=""`, `4/4` bucket privat, `0` invalid constraints; migrasi `0001`–`0026` tidak diubah). Menutup urutan lock kanonik (`DEF-G15B1-01`), revalidasi `salary_components` `PAY-05` (`DEF-G15B1-02`), integrasi atomik Enterprise Approval Engine (`DEF-G15B1-03`), trigger immutability `BEFORE UPDATE` (`DEF-G15B1-04`), active-company boundary (`DEF-G15B1-06`), serta double-checked concurrent idempotency (`DEF-G15B1-08`).
- **SQL Acceptance & Concurrency (`PASS LIVE DATABASE`):** **`19/19` SQL acceptance PASS** (`0 FAIL`, termasuk `supabase/tests/g15b1_payroll_e2e_acceptance.sql` baru & 6 fixture state-independent); **`8/8` konkurensi multi-sesi paralel PASS** dengan bukti `pg_locks` (`0` deadlock, `matches_canonical_key=t`, `CO-B1A` vs `CO-B1B` paralel non-blocking `187ms`, `PRE_BASELINE === POST_BASELINE`).
- **Authenticated Security (`PASS AUTHENTICATED`):** **`42/42` uji real JWT + `ANON_KEY` PASS** lintas 9 persona (`P0`–`P9`), `6/6` direct write diblokir, Finance `P3` `0` baris `salary_components` & `4/4` private Storage buckets diblokir (`Object not found`), delegasi aktif→cabut terverifikasi, `PI-HQ (IDR)` (`Rp28.250.000`) & `PI-SG (SGD)` (`SGD 12.550`) terisolasi ketat tanpa penjumlahan lintas mata uang.
- **Browser E2E & Visual QA Chrome `159.0.8154.112` (`PASS BROWSER E2E`):** **`23/23` skenario PASS** lintas 7 perjalanan pengguna (`P1`, `P3`, `P5`, `P8`, `P9`, `P0`, `P4`/`P6` `/403`) + **`16` PNG** pada `1440`/`1280`/`768`/`390` px (`0` overflow, `0` console/HTTP/page errors, `0` non-localhost calls); `DEF-G15B1-09` (`1280px` KPI clipping) & `DEF-G15B1-10` (toolbar kosong Finance) diperbaiki dan diverifikasi ulang secara visual. Vite (`5173`) dan Chrome (`9222`) sudah dihentikan bersih.
- **Frontend Regression (`PASS STATIC` / `PASS MOCKED UNIT TEST`):** `npm run lint` (`0`), `npm run typecheck` (`0`), Vitest **`23/23` file / `111/111` tes** (termasuk `tests/unit/g15b1-payroll-e2e.test.tsx`), `npm run build` (`12,45s`, `exit 0`).
- **Laporan G15-B.1:** [G15_B1_PAYROLL_AUDIT_REPORT.md](G15_B1_PAYROLL_AUDIT_REPORT.md), [G15_B1_PAYROLL_IMPLEMENTATION_REPORT.md](G15_B1_PAYROLL_IMPLEMENTATION_REPORT.md), [G15_B1_PAYROLL_TEST_REPORT.md](G15_B1_PAYROLL_TEST_REPORT.md), [G15_B1_PAYROLL_SECURITY_REPORT.md](G15_B1_PAYROLL_SECURITY_REPORT.md), [G15_B1_PAYROLL_CONCURRENCY_REPORT.md](G15_B1_PAYROLL_CONCURRENCY_REPORT.md), [G15_B1_PAYROLL_DEFECT_REGISTER.md](G15_B1_PAYROLL_DEFECT_REGISTER.md).


---
## Pembaruan G15-B.2 — Enterprise Analytics, ETL, Reporting & Admin Operations E2E (2026-12-20) — G15-B.2 COMPLETE
- **Status Akhir Gerbang G15-B.2:** **`G15-B.2 COMPLETE`** (`9/9` defect `DEF-G15B2-01` s.d. `DEF-G15B2-09` **`CLOSED`**, **`0` defect terbuka** pada P0/P1/P2/P3). Produksi tetap belum dideploy, DB produksi tidak tersentuh, anggaran `Rp0`, dan **STOP sebelum G15-B.3**.
- **Database (`0028` — `PASS LIVE DATABASE`):** Migrasi aditif `0028_g15b2_analytics_etl_reporting_hardening.sql` diterapkan 2× idempoten (`28/28` migrasi, `53/53` tabel RLS aktif termasuk tabel append-only `public.report_export_logs`, `152/152` `SECURITY DEFINER` berset `search_path=""`, `4/4` bucket privat, `0` invalid constraints di `public`; migrasi `0001`–`0027` tidak diubah). Menutup `DEF-G15B2-01` (`get_group_dashboard_v2` hari kerja cuti aktual + filter org/tanggal + tren bulanan), `DEF-G15B2-02` (6 domain Scope A + multi-source freshness), `DEF-G15B2-03` (`refresh_attendance_facts_v2` full/incremental/retry + single-pass CTE `ot_daily` + `report_export_logs`), `DEF-G15B2-04` (11 laporan `get_hr_report` + filter tanggal & currency `payroll_final`), `DEF-G15B2-06` (`get_workforce_analytics` cutoff parity & 1 `MATERIALIZED` CTE), dan `DEF-G15B2-07` (`department_manager` isolation & `overtime.view` gate).
- **SQL Acceptance, Concurrency & Benchmarks (`PASS LIVE DATABASE` / `PERFORMANCE BENCHMARK`):** **`20/20` SQL acceptance PASS** (termasuk `supabase/tests/g15b2_analytics_etl_reporting_acceptance.sql` baru dengan rekonsiliasi 9 domain); **`2/2` ETL concurrency 2-sesi PASS** (`ETL-C1` advisory lock `etl:attendance_facts:<co>` `matches_key=t`, `0` dupes; `ETL-C2` lintas perusahaan paralel `103ms`, `PRE_BASELINE === POST_BASELINE = 9|2|156|1`); real `EXPLAIN (ANALYZE, BUFFERS)`: ETL OT join **`3.0×` lebih cepat (`-99.2%` buffer hits)**, `get_workforce_analytics` **`-55.0%` latency (`41.496 ms → 18.676 ms`)**, `get_hr_analytics` **`-22.0%`**, `get_group_dashboard_v2` **`-18.0%` (`-59.6%` buffer hits)**.
- **Authenticated Security (`PASS AUTHENTICATED`):** **`29/29` uji real JWT + `ANON_KEY` PASS** lintas 8 persona (`P0`, `P1`, `P3`, `P4`, `P5`, `P7`, `P8`, `P9`): Finance RBAC (`3` laporan finansial diizinkan, `employees`/`attendance`/`leave` `FORBIDDEN`), Dept Manager `P4` terisolasi ke `ENG` saja (`3` aktif, payroll `null`), `4/4` direct table writes diblokir, parameter tampering lintas perusahaan `CROSS_COMPANY_FORBIDDEN`, `PI-HQ (IDR Rp28.250.000)` vs `PI-SG (SGD 12.550)` terisolasi ketat.
- **Browser E2E & Visual QA Chrome `159.0.8154.112` (`PASS BROWSER E2E`):** **`23/23` assertions PASS** lintas 7 perjalanan peran (`J1–J7`) + **`19` PNG** pada `1440`/`1280`/`768`/`390` px (`0` overflow, `0` non-localhost requests, `0` console/HTTP/page errors), termasuk **unduhan nyata browser** `.csv`, OOXML `.xlsx` (`7.041 B`, `PK\x03\x04`), dan Landscape A4 `.pdf` (`9.239 B`, `%PDF-`) + live `Export History Audit Trail`. Menangkap & langsung menutup sisa `WorkforceKpiCards.tsx` (`DEF-G15B2-05`), label `"WITA WITA"` (`DEF-G15B2-08`), dan 404 `/favicon.ico` (`DEF-G15B2-09`). Port `5173`/`9222` bersih tertutup.
- **Frontend Regression (`PASS STATIC` / `PASS MOCKED UNIT TEST`):** `npm run lint` (`0`), `npm run typecheck` (`0`), Vitest **`24/24` file / `116/116` tes** (termasuk `tests/unit/g15b2-analytics-etl-reporting.test.tsx`), `npm run build` (`11,81s`, `exit 0`).
- **Laporan G15-B.2:** [G15_B2_ANALYTICS_AUDIT_REPORT.md](G15_B2_ANALYTICS_AUDIT_REPORT.md), [G15_B2_ETL_IMPLEMENTATION_REPORT.md](G15_B2_ETL_IMPLEMENTATION_REPORT.md), [G15_B2_REPORTING_ACCEPTANCE_REPORT.md](G15_B2_REPORTING_ACCEPTANCE_REPORT.md), [G15_B2_DATA_RECONCILIATION_REPORT.md](G15_B2_DATA_RECONCILIATION_REPORT.md), [G15_B2_SECURITY_REPORT.md](G15_B2_SECURITY_REPORT.md), [G15_B2_PERFORMANCE_REPORT.md](G15_B2_PERFORMANCE_REPORT.md), [G15_B2_BROWSER_E2E_REPORT.md](G15_B2_BROWSER_E2E_REPORT.md), [G15_B2_DEFECT_REGISTER.md](G15_B2_DEFECT_REGISTER.md), [G15_B2_FINAL_ACCEPTANCE_REPORT.md](G15_B2_FINAL_ACCEPTANCE_REPORT.md).


## G15-B.3 — Enterprise RBAC, Delegation & Approval Engine E2E (2026-12-21)
- **Status:** COMPLETE (Lokal Terisolasi — *STOP sebelum G15-B.4*).
- **Migrasi:** `0029_g15b3_rbac_delegation_approval_hardening.sql` (aditif; `0001`–`0028` tidak diubah).
- **Cakupan:** Hardening RBAC & scope `company`, `update_permission_delegation`, advisory lock kanonik `rbac_delegation:<id>` / `approval_instance:<id>` / `approval_submit:<mod>:<id>`, tabel baru `public.notifications` + `NotificationBell`, `previous_status`/`new_status` pada `approval_step_decisions`, 4 composite index performa, perbaikan `DEF-G15B3-01` s.d. `DEF-G15B3-15` (**`15/15 CLOSED`**).
- **Bukti:** `29/29` migrasi, `54/54` RLS, `160/160` `SECURITY DEFINER`, `21/21` SQL acceptance, `35/35` Auth 8 persona, `8/8` concurrency (`C1–C8`), `25/25` Browser E2E (`J1–J12` + 4 viewport, `20` screenshot), `0` error/external req.
- **Laporan:** `docs/G15_B3_FINAL_ACCEPTANCE_REPORT.md` (dan 7 laporan pendamping `docs/G15_B3_*.md`).


---
## Pembaruan G15-B.4 — Core HR, Lifecycle, Attendance, GPS, Scheduling, Reconciliation & Prussian/Celadon UI/UX (2026-12-25) — G15-B.4 COMPLETE
- **Status Akhir Gerbang G15-B.4:** **`G15-B.4 COMPLETE`** (lingkungan lokal terisolasi; **`0` defect P0/P1/P2 terbuka**, **`13` CLOSED**, **`2` OPEN/P3 minor non-blocker**). **Belum production-ready / belum dideploy**; DB produksi dan `.env.local` tidak disentuh; **STOP menunggu review pemilik sebelum G15-B.5**.
- **Database (`0030` & `0031` — `PASS LIVE DATABASE`):** Migrasi aditif `0030_g15b4_core_hr_lifecycle_hardening.sql` (`EXP-1`, `EXP-2`, `EXP-3`, `M01–M04`) dan `0031_g15b4_attendance_shift_reconciliation_hardening.sql` (`DEF-G15B4-01`, `M05–M08`, `EXP-4`): **`31/31`** migrasi, **`64/64`** tabel ber-RLS aktif, **`174/174`** fungsi `SECURITY DEFINER` berset `search_path` aman, **`4/4`** bucket Storage privat, **`0`** unvalidated constraints, **`33/33` SQL acceptance PASS** (`18/18` Batch 1 + `15/15` Batch 2).
- **Authenticated Security (`PASS AUTHENTICATED`):** **`22/22 PASS`** (`12/12` Batch 1 + `10/10` Batch 2) dengan HS256 JWT `authenticated` nyata + `ANON_KEY` lintas `P0, P1, P4, P5, P7, P8, P9` (isolasi `PI-HQ` vs `PI-SG`, `P9` dual-company, anti-tampering `employee_id`/`company_id`/`office_id`).
- **Concurrency 2-Sesi (`PASS CONCURRENCY`):** **`8/8 PASS`** (`C1–C8`) dengan bukti langsung `pg_locks` & `pg_stat_activity` (`0` duplicate, `0` lost update, `0` deadlock, `0` cross-company leak).
- **UI/UX Prussian & Celadon + Gate Statis & Unit (`PASS STATIC` / `PASS MOCKED UNIT`):** Migrasi token resmi **Prussian & Celadon** (`#13222E`, `#2F6660`, `#F4F7F6`, `#98C4BA`), `overflow-x: clip`, single tombol `Keluar`, timezone dinamis entitas, ikon Lucide SVG pada `StatusChip`, skeleton shimmer `MetricCard`, grafik Recharts 2.15 + `EXP-1` di `AdminDashboardPage`, serta timeline `EXP-1`/`EXP-3` di drawer `AdminEmployeesPage`. `npm run lint` (`0`), `npm run typecheck` (`0`), `npm run build` (`0`), Vitest **`26/26` file / `125/125` tes** (termasuk perbaikan `g7-employee-leave-ess.test.tsx`).
- **Browser E2E, Visual QA & Benchmark (`PASS BROWSER E2E` / `PERFORMANCE BENCHMARK`):** **`12/12` perjalanan `J1–J12` PASS** (`0` console/page/unexpected HTTP errors), **`16/16` Visual QA 4 viewport (`1440/1280/768/390` px, `18` PNG, `0` overflow)**, `EXPLAIN (ANALYZE, BUFFERS)` Q1–Q4 sub-ms (`0.036–0.583 ms`, `0` disk read).
- **Laporan G15-B.4:** [G15_B4_CORE_HR_AUDIT_REPORT.md](G15_B4_CORE_HR_AUDIT_REPORT.md), [G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md](G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md), [G15_B4_ATTENDANCE_REPORT.md](G15_B4_ATTENDANCE_REPORT.md), [G15_B4_GPS_VALIDATION_REPORT.md](G15_B4_GPS_VALIDATION_REPORT.md), [G15_B4_SCHEDULING_REPORT.md](G15_B4_SCHEDULING_REPORT.md), [G15_B4_MULTI_COMPANY_SECURITY_REPORT.md](G15_B4_MULTI_COMPANY_SECURITY_REPORT.md), [G15_B4_CONCURRENCY_REPORT.md](G15_B4_CONCURRENCY_REPORT.md), [G15_B4_BROWSER_E2E_REPORT.md](G15_B4_BROWSER_E2E_REPORT.md), [G15_B4_DEFECT_REGISTER.md](G15_B4_DEFECT_REGISTER.md), [G15_B4_FINAL_ACCEPTANCE_REPORT.md](G15_B4_FINAL_ACCEPTANCE_REPORT.md).


---

## Milestone G15-B.5 — Payroll Expansion & Compensation (COMPLETE — Local Isolated Dev)

**Status:** **G15-B.5 COMPLETE** *(local isolated dev, belum production-ready / belum dideploy; seluruh perhitungan statutory & bank batch CSV bersifat simulasi non-filing)*  
**Baseline Sebelum G15-B.5:** Git `752f00d` (`v2.0-g15-b4-complete`, `31/31` migrasi, `64/64` RLS, `174/174` safe `SECURITY DEFINER`, `125/125` Vitest).

### Ringkasan Penyelesaian (Batch 0–1 + Phase A–D)
1. **Database Aditif (`0032` & `0033`):**
   - `0032_g15b5_prorata_statutory_engine.sql`: Menambahkan `employee_tax_profiles`, `statutory_rule_sets` (`BPJS_ID_2024`, `CPF_SG_SIM_2025`), `pph21_ter_brackets` (125 tier PP 58/2023 TER A/B/C), `payroll_statutory_breakdowns` (immutable saat final), kolom tautan `post_lock_adjustment_queue.applied_payroll_period_id`, serta RPC `upsert_employee_tax_profile`, `calculate_employee_prorata`, `calculate_statutory_deductions`, `compute_payroll_period_statutory`, dan pembaruan kompatibel `finalize_payroll`.
   - `0033_g15b5_offcycle_revision_bank_batch.sql`: Menambahkan `payroll_offcycle_runs`, `payroll_offcycle_items`, `payroll_revision_runs` (append-only + CHECK & RPC SoD `approved_by <> requested_by`), `payroll_revision_items`, `payroll_bank_batches` (`simulation_only = true`, append-only, SHA-256), serta RPC `generate_thr_offcycle_run`, `generate_final_settlement_run`, `finalize_offcycle_run`, `create_payroll_revision_run`, `approve_and_finalize_revision_run`, `generate_synthetic_bank_batch`.
   - **Baseline Live DB Aktual:** **`33/33` migrasi**, **`73/73` tabel RLS aktif**, **`192/192` fungsi `SECURITY DEFINER` aman (`search_path = ''`)**, **`4/4` bucket Storage privat**, **`0` unvalidated constraints**, periode final Nov 2026 utuh (`PI-HQ` net `Rp28.250.000`, `PI-SG` `2` record SGD).
2. **Frontend Payroll & Payslip PDF v2 (Prussian & Celadon):**
   - Pembaruan `src/features/payroll/payrollService.ts`, `AdminPayrollPage.tsx`, `PayrollExpansionPanels.tsx`, `EmployeePayrollPage.tsx`, `payslipPdf.ts`, `src/types/domain.ts`, dan `src/lib/errors.ts`.
   - Pembersihan penuh legacy (`#FECACA`/`#BBF7D0`/`#1C3829`, `"simulasi akademik"`, label statis `"(WITA)"` → timezone dinamis perusahaan aktif).
3. **Bukti Terpisah 7 Gate:**
   - `PASS STATIC`: `3/3` (`lint`, `typecheck`, `build` EXIT 0).
   - `PASS MOCKED UNIT`: `129/129` (`27/27` file, termasuk `g15b5-payroll-expansion-ui.test.tsx`).
   - `PASS LIVE DATABASE`: `25/25` SQL acceptance (`15/15` `0032` + `10/10` `0033` + backward-compat `g15b1`).
   - `PASS AUTHENTICATED`: `22/22` HS256 JWT + `ANON_KEY` (`12/12` Batch 1 + `10/10` Phase A).
   - `PASS CONCURRENCY`: `6/6` skenario 2-sesi PostgreSQL (`pg_locks`).
   - `PASS BROWSER E2E & VISUAL QA`: `6/6` E2E + `12/12` Visual QA (`1440/1280/768/390px`, `0` horizontal overflow, `0` console/page/unexpected HTTP errors, `0` remote `supabase.co`).
   - `PERFORMANCE BENCHMARK`: `4/4` `EXPLAIN (ANALYZE, BUFFERS)` sub-ms (`0.020–0.268 ms`, `0` disk read).
4. **Defect Register:** `4/4` defect (`DEF-G15B5-01..04`) **CLOSED**; **`0` P0/P1/P2 terbuka**. Laporan lengkap tersedia di `docs/G15_B5_PAYROLL_EXPANSION_REPORT.md`, `docs/G15_B5_DEFECT_REGISTER.md`, dan `docs/G15_B5_FINAL_ACCEPTANCE_REPORT.md`.


---

## Milestone G15-B.6 — Enterprise Integration & System Reliability (COMPLETE — Local Isolated Dev)

**Status:** **G15-B.6 COMPLETE** *(local isolated dev, belum production-ready / belum dideploy; tanpa webhook/API eksternal riil)*  
**Baseline Sebelum G15-B.6:** Git `ebd8f9f` (`v2.0-g15-b5-complete`, `33/33` migrasi, `73/73` RLS, `192/192` safe `SECURITY DEFINER`, `129/129` Vitest).

### Ringkasan Penyelesaian (Phase A–D)
1. **Database Aditif (`0034_g15b6_enterprise_integration_reliability.sql`):**
   - Menambahkan 5 tabel ber-RLS + composite FK: `integration_webhook_endpoints` (SSRF-hardened), `integration_outbox_events` (`SKIP LOCKED` + retry backoff + DLQ), `integration_delivery_attempts` (append-only immutable), `integration_api_keys` (zero plaintext: `key_prefix` + `key_hash_sha256`), dan `system_reliability_audits`.
   - Menambahkan 9 RPC `SECURITY DEFINER` (`SET search_path = ''`) + 1 fungsi trigger immutability (`+10` total).
   - **Baseline Live DB Aktual:** **`34/34` migrasi**, **`78/78` tabel RLS aktif**, **`202/202` fungsi `SECURITY DEFINER` aman**, **`4/4` bucket Storage privat**, **`0` unvalidated constraints**.
2. **Frontend Konsol Integrasi & Reliabilitas + Penutupan 2 Polish P3:**
   - Menambahkan `src/features/integrations/integrationService.ts` dan `AdminIntegrationsPage.tsx` (rute `/admin/integrations` + navigasi sidebar `AppShell.tsx` khusus otorisasi `access_control.manage` / `organization.manage`) bertema resmi **Prussian & Celadon**.
   - Menutup `DEF-G15B4-UI-MINOR-01` (`LoginPage.tsx`, `FreshnessBanner.tsx`, `AdminDashboardPage.tsx`, `AdminAnalyticsPage.tsx` bebas `"akademik"` dan `"WITA"` statis) dan `DEF-G15B4-UI-MINOR-02` (topbar mobile `390px` `AppShell.tsx` bersih tanpa terpotong).
3. **Bukti Terpisah 7 Gate:**
   - `PASS STATIC`: `3/3` (`lint`, `typecheck`, `build` EXIT 0).
   - `PASS MOCKED UNIT`: `133/133` (`28/28` file, termasuk `g15b6-integrations-reliability-ui.test.tsx`).
   - `PASS LIVE DATABASE`: `8/8` SQL acceptance (`g15b6_integration_reliability_acceptance.sql`).
   - `PASS AUTHENTICATED`: `10/10` HS256 JWT + `ANON_KEY` lintas `ANON, P0–P9`.
   - `PASS CONCURRENCY`: `4/4` skenario 2-sesi PostgreSQL (`pg_locks`: `FOR UPDATE SKIP LOCKED` 0 overlap, `advisory:ExclusiveLock`).
   - `PASS BROWSER E2E & VISUAL QA`: `5/5` E2E + `9/9` Visual QA (`1440/1280/768/390px`, `0` overflow, `0` header overflow, `0` console/page/unexpected HTTP errors, `0` remote `supabase.co`).
   - `PERFORMANCE BENCHMARK`: `4/4` `EXPLAIN (ANALYZE, BUFFERS)` sub-ms (`0.031–0.066 ms`, `0` disk read).
4. **Defect Register:** `3/3` (`DEF-G15B4-UI-MINOR-01`, `DEF-G15B4-UI-MINOR-02`, `DEF-G15B6-01`) **CLOSED**; **`0` P0/P1/P2/P3 terbuka**. Rujukan: `docs/G15_B6_INTEGRATION_RELIABILITY_REPORT.md`, `docs/G15_B6_DEFECT_REGISTER.md`, `docs/G15_B6_FINAL_ACCEPTANCE_REPORT.md`.


---

## Milestone G15-C — Full System UAT & Sign-Off (COMPLETE — Local UAT Lulus, Siap G15-D)

**Status:** **G15-C COMPLETE** *(local UAT lulus penuh pada lingkungan lokal terisolasi; belum dideploy ke produksi; siap masuk G15-D Staging & Production Readiness)*  
**Baseline Masuk:** Git `16dce97` (`v2.0-g15-b6-complete`)

### Ringkasan Eksekusi & Hasil Aktual (Phase A–D)
1. **Full Cross-Milestone Regression (Phase A):**
   - `8/8` skrip SQL acceptance `G15-B.1` s.d. `G15-B.6` lulus `EXIT=0` (`BEGIN ... ROLLBACK`, 0 regresi).
   - `PASS STATIC` (`3/3`: `lint`, `typecheck`, `build` EXIT 0) & `PASS MOCKED UNIT` (`28/28` file, `133/133` tes PASS).
2. **8 Cross-Domain UAT Journeys & Visual QA (Phase B):**
   - **`8/8` UAT PASS** (`UAT-01` Hire-to-Pay HQ IDR, `UAT-02` Multi-Country SG & Dual `P9`, `UAT-03` Delegation/Leave/SoD, `UAT-04` Bulk Transfer/Anti-Cycle/Offboarding-to-Settlement, `UAT-05` Controlled Revision + ETL/Headcount, `UAT-06` Outbox/DLQ/API Key/Reliability Audit, `UAT-07` Security & Storage Negative Penetration Matrix, `UAT-08` Full-App Visual QA Sweep 4 viewport `24/24`).
   - Meliputi seluruh 9 persona aktif (`P0, P1, P3, P4, P5, P6, P7, P8, P9`) + `ANON` menggunakan HS256 JWT nyata + `ANON_KEY`, `0` request ke `supabase.co`, `0` console/page/unexpected HTTP errors, `0` horizontal/header overflow, `0` `"akademik"`, `0` static `WITA`.
3. **2 Perbaikan Bugfix-Only P1 Ditemukan & Ditutup Saat UAT:**
   - `DEF-G15C-01` (P1, CLOSED): Migrasi aditif bugfix `0035_g15c_uat_p1_employee_contract_autosync.sql` (`AFTER INSERT` trigger untuk auto-provision `person` & kontrak awal saat onboarding karyawan baru; `0001–0034` tidak diubah). Baseline aktual: `35/35` migrasi, `78/78` RLS, `203/203` safe `SECURITY DEFINER`, `4/4` bucket privat, `0` unvalidated constraints.
   - `DEF-G15C-02` (P1, CLOSED): Penggantian label `WITA` statis ke timezone dinamis di `AdminApprovalMonitoringPage.tsx`.
4. **Cleanup & Sign-Off (Phase C–D):**
   - Seluruh 20 tabel DB kembali persis ke row count pra-UAT (`nov2026_hq_net=28250000`), port sementara `5175` & `9222` bersih (`0 Listen`), `0` defect terbuka. Laporan: `docs/G15_C_FULL_SYSTEM_UAT_REPORT.md` & `docs/G15_C_UAT_SIGNOFF_REPORT.md`.


---

## Milestone G15-D — Staging & Production Readiness Audit, Runbook & RC Sign-Off (COMPLETE — `v2.0-rc1`)

**Status:** **G15-D COMPLETE** *(Local Release Candidate `v2.0-rc1` Ready for Staging Provisioning — **NOT Deployed to Production**)*  
**Baseline Masuk:** Git `0c00b40` (`v2.0-g15-c-uat-complete`, `35/35` migrasi, `78/78` RLS, `203/203` safe `SECURITY DEFINER`, `133/133` Vitest)

### Ringkasan Hasil Audit & Deliverables (Phase A–D)
1. **Security, Bundle, Env Contract & Dependency Audit (Phase A):**
   - Scan `src/` & `dist/`: `0` `service_role`, `0` hardcoded JWT (`eyJ...`), `0` `dangerouslySetInnerHTML`/`eval`, `0` `"akademik"` (4 teks sisa dibersihkan di `AdminDataPage.tsx`, `EmployeeProfilePage.tsx`, `SettingsPage.tsx`, `reportPdf.ts`), `0` fallback URL lokal pada klien Supabase.
   - `npm audit --omit=dev`: **`0` vulnerabilities** (`0` total across all severities).
   - `.env.example` diperbarui dengan kontrak dokumentasi placeholder-only (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, 0 secret).
   - Bundle build tercatat (`index-*.js`: `1.102,07 kB` raw / `260,58 kB` gzip; `index.css`: `50,13 kB` / `9,51 kB` gzip).
2. **Database DR & Reliability Audit (Phase B):**
   - Verifikasi katalog: `35/35` migrasi (`0001–0035`), `78/78` RLS, `203/203` safe `SECURITY DEFINER`, `4/4` Storage privat, `0` unvalidated constraints, Nov 2026 final utuh (`28.250.000`).
   - Uji `pg_dump --schema=public --schema-only` ke OS temp: `EXIT=0`, `2.515.982` bytes, `78` tabel `CREATE TABLE`, file temp dihapus bersih (`temp_dump_removed=True`).
   - `run_system_reliability_audit` (dalam `BEGIN ... ROLLBACK`): **`healthy`** (`rls=100.00%`, `secdef=100.00%`, `buckets=4`, `unval=0`, `dlq=0`) untuk `PI-HQ` dan `PI-SG`.
3. **Production Readiness Kit (Phase C):**
   - Dibuat: `docs/G15_D_PRODUCTION_READINESS_AUDIT.md`, `docs/G15_D_STAGING_DEPLOYMENT_RUNBOOK.md`, dan `docs/G15_D_FINAL_RELEASE_CANDIDATE_REPORT.md`.
4. **Final Gate Re-Verification (Phase D):** `PASS STATIC` (`3/3`) & `PASS MOCKED UNIT` (`28/28` file, `133/133` tes PASS), `0` defect terbuka, `0` file dump/scratch di repo, `0` port sementara terbuka.
