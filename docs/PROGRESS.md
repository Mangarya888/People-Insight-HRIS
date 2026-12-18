# PeopleInsight — Project Progress Tracker

> **Terakhir Diperbarui:** 18 Desember 2026 | **Gate Aktif:** G6 (Release, Hardening, Deployment & Academic Docs) + validasi HRIS 2.0 Task 04B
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
| **G6** | Hardening, QA, Deploy & Academic Docs | `IN PROGRESS` | Historical checks are retained below; current local HRIS 2.0 checks are recorded in the latest validation section (43 unit tests pass). | Deploy Vercel Hobby (`T29`), UAT 5 akun & HP HTTPS (`T10`, `T14`, `T30`), SQL acceptance, serta inspeksi screenshot browser (`VQ-06`/`VQ-07`) belum diverifikasi. |

---

## Ringkasan Verifikasi Historis (9 Des 2026)

- **`npm run lint`:** **PASS** (0 errors, 0 warnings).
- **`npm run typecheck`:** **PASS** (exit code `0`).
- **`npm run test`:** **PASS** (`7` test files, `29` tests passed).
- **`npm run build`:** **PASS** (exit code `0`, bundle vendor terpisah).
- **Secret scan (`src/` & `dist/`):** **PASS** (0 temuan `SERVICE_ROLE` / `service_role`).
- **`python scripts/validate_csv.py`:** **PASS** (`total=6, valid=2, rejected=4`; `presence=70.0%, late=28.57%, absent=10.0%`).
- **Cloud Deploy & HP UAT (`T10`, `T14`, `T29` cloud, `T30`, `VQ-06`/`VQ-07`):** **BLOCKED** — menunggu push ke GitHub personal pemilik, deploy Vercel Hobby (`docs/DEPLOYMENT.md`), dan pengujian perangkat HTTPS nyata.

## Validasi Lokal HRIS 2.0 Terbaru (18 Des 2026)

- **`npm run lint`:** PASS (exit code 0).
- **`npm run typecheck`:** PASS (exit code 0).
- **`npm run test`:** PASS (9 file, 43 test lulus).
- **`npm run build`:** PASS (exit code 0); bundler tetap menampilkan peringatan ukuran chunk >500 kB dan anotasi komentar dependency yang dihapus.
- **SQL acceptance (`g6_manager_leave_acceptance.sql`, `g7_leave_policy_acceptance.sql`):** BLOCKED — pengguna mengonfirmasi database development/test terpisah tersedia, tetapi sesi ini tidak memiliki `psql`, Supabase CLI, Docker, atau variabel koneksi DB yang dikonfigurasi. Tidak ada uji tulis dijalankan pada production.
- **Visual smoke check:** Partial — screenshot login lokal pada viewport browser `819×944` diperiksa. Halaman HRIS 2.0 yang memerlukan sesi Supabase dan viewport wajib `1440/1280/768/390/360` belum diverifikasi karena environment Supabase tidak terkonfigurasi pada preview.
- **Device UAT/deployment:** BLOCKED / belum diverifikasi pada sesi ini.

---

## HRIS 2.0 — Task 01, Task 02 & Task 03: Manager Hierarchy & Multi-Level Leave Approval

- **Task 01 (Database & Backend):** `REPORTED COMPLETED` (tracker terdahulu menyebut migration `0006_manager_hierarchy_leave_approval.sql` telah diterapkan; penerapan tidak diverifikasi pada sesi ini).
- **Task 02 (Frontend Integration):** `COMPLETED` (kode UI & unit tests selesai, dan pemilik telah mengonfirmasi UAT browser manual berhasil pada alur utama hierarki manajer dan persetujuan izin bertingkat).
  - **File dimodifikasi/dibuat:** `src/types/domain.ts`, `src/features/employees/employeeSchemas.ts`, `src/features/employees/employeeService.ts`, `src/features/employees/AdminEmployeesPage.tsx`, `src/features/leaves/leaveService.ts`, `src/features/leaves/ApprovalTimeline.tsx`, `src/features/leaves/EmployeeLeavesPage.tsx`, `src/features/leaves/AdminLeavesPage.tsx`, `tests/unit/g6-manager-hierarchy-leave.test.tsx`.
  - **Fungsionalitas selesai:** Pemilih atasan langsung pada master karyawan, pemetaan 6 status izin, linimasa persetujuan (`get_leave_approval_logs`), revisi & kirim ulang (`resubmit_leave_request`), tab `Persetujuan Tim` (`get_manager_leave_requests`, `manager_review_leave_request`), pemisahan antrean HR (`Menunggu HR` vs `Menunggu Atasan / Revisi`), serta eskalasi HR (`admin_escalate_leave_to_hr`).
- **Task 03 (Integration, Security & Regression Validation):** `IN PROGRESS` (lint/typecheck/test/build lulus secara lokal; SQL acceptance belum dijalankan).
  - **Status Verifikasi Live DB / Keamanan:** `g6_manager_leave_acceptance.sql` berstatus `BLOCKED`; database development/test terpisah tersedia menurut pengguna, tetapi tooling/koneksi tidak tersedia dalam sesi ini. Jangan menjalankan uji tulis pada production.
  - **Keterbatasan:** Pengujian RLS lintas-pengguna terotomatisasi pada DB dev terpisah dan audit screenshot visual otomatis (`VQ-06`/`VQ-07`) masih menunggu lingkungan uji yang sesuai.

## HRIS 2.0 — Task 04A & Task 04B: Advanced Leave Policy & Entitlement

- **Task 04A (Architecture & Consistency Design):** `COMPLETED` (disetujui pemilik).
- **Task 04B (Database & Backend Implementation):** `IN PROGRESS` (migration `0007_advanced_leave_management.sql` dan `supabase/tests/g7_leave_policy_acceptance.sql` telah diperkeras; menunggu eksekusi SQL dev & penerapan ke Supabase).
- **Task 04C (HR Leave Administration Frontend):** `COMPLETED` (UI administrasi HR terhubung dengan kontrak RPC migrasi 0007, lulus `lint`/`typecheck`/`test`/`build`; menunggu migrasi 0007 diterapkan untuk UAT live).
  - **File dibuat/diperbarui:** `src/lib/errors.ts`, `src/types/domain.ts`, `src/features/leaves/leavePolicySchemas.ts`, `src/features/leaves/leaveTypeService.ts`, `src/features/leaves/leavePolicyService.ts`, `src/features/leaves/employeeLeavePolicyService.ts`, `src/features/leaves/leaveOperationsService.ts`, `src/features/leaves/leaveService.ts`, `src/features/leaves/AdminLeaveManagementPage.tsx`, `src/features/leaves/AdminLeavesPage.tsx`, `src/features/leaves/components/*`, `src/app/router.tsx`, `src/app/layouts/AppShell.tsx`, `tests/unit/g7-hr-leave-admin.test.tsx`.
  - **Fitur menunggu deployment migrasi 0007:** Eksekusi live atas `admin_upsert_leave_type`, `admin_upsert_leave_policy`, `admin_assign_employee_leave_policy`, `admin_run_leave_accrual`, `admin_run_leave_carry_forward`, `admin_expire_leave_balances`, `admin_adjust_leave_balance`, `admin_reverse_leave_deduction`, `admin_attach_leave_policy_snapshot`, dan `get_employee_leave_ledger`.
  - **Status SQL Acceptance Tests (`g7_leave_policy_acceptance.sql`):** `BLOCKED` sampai dapat dijalankan pada database development/test; uji concurrency multi-sesi membutuhkan dua koneksi DB terpisah.
