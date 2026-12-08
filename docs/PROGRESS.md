# PeopleInsight — Project Progress Tracker

> **Terakhir Diperbarui:** 8 Desember 2026 | **Gate Aktif:** G1 (Project Foundation, Auth, Master & RLS)  
> **Status Legend:** `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `COMPLETED`  
> **Aturan Pelaporan:** Fitur atau gate hanya boleh ditandai `COMPLETED` setelah acceptance criteria, unit/SQL/E2E tests, build/lint/typecheck, dan visual quality checks yang relevan diverifikasi dengan bukti aktual.

---

## Ringkasan Status per Gate

| Gate | Nama Gate | Status | Ringkasan Pencapaian | Prasyarat / Blocker |
|---|---|---|---|---|
| **G0** | Planning & High-Fidelity UI Prototype | `COMPLETED` | Disetujui pengguna (`"g0 disetujui lanjutkan g1"`). `IMPLEMENTATION_PLAN.md`, `ERD.md`, prototipe UI G0 selesai dan prototipe bypass sudah dibersihkan saat masuk G1. | — |
| **G1** | Project Foundation, Auth, Master & RLS | `IN PROGRESS` | Migration `0001_g1_foundation.sql`, `seed.sql`, skrip RLS `g1_rls_acceptance.sql`, skrip provisioning lokal, `vercel.json`, Auth/ProtectedRoute nyata, CRUD Karyawan/Departemen, Pengaturan akun, serta `lint`/`typecheck`/`test` (9/9)/`build` lokal **PASS**. | Live Supabase project & `.env.local` belum tersedia untuk menjalankan migration, provisioning 5 akun, uji live `T01`–`T05`, dan audit screenshot browser (`DevToolsActivePort` tidak aktif). |
| **G2** | Employee Self-Service & Documents | `NOT STARTED` | Belum dimulai. | Penyelesaian & verifikasi live Gate G1. |
| **G3** | Smart Attendance & Leave Management | `NOT STARTED` | Belum dimulai. | Penyelesaian Gate G1 & G2, konfigurasi koordinat kantor uji oleh Admin. |
| **G4** | Simple Payroll & PDF Payslip | `NOT STARTED` | Belum dimulai. | Penyelesaian Gate G3. |
| **G5** | Data Engineering, Analytics & Reports | `NOT STARTED` | Belum dimulai. | Penyelesaian Gate G3 & G4. |
| **G6** | Hardening, QA, Deploy & Academic Docs | `NOT STARTED` | Belum dimulai. | Penyelesaian Gate G1–G5. |

---

## Detail Kemajuan & Bukti Gate G1 (`IN PROGRESS`)

### Pekerjaan Selesai
- **Database & Security (`supabase/`):**
  - `supabase/migrations/0001_g1_foundation.sql`: tabel `profiles`, `departments`, `employees`, `office_locations`; helper `is_admin()`, `current_employee_id()`, `is_active_employee()`, `today_wita()`; RLS aktif di semua tabel; `REVOKE` direct writes; RPC `SECURITY DEFINER` (`SET search_path = ''`): `get_my_session_context`, `admin_list_provisioned_profiles`, `admin_upsert_department`, `admin_upsert_employee`, `admin_set_employee_status`.
  - `supabase/seed.sql`: data sintetis awal departemen (`ENG`, `OPS`, `FIN`) dan 4 master karyawan (tanpa password).
  - `supabase/tests/g1_rls_acceptance.sql`: skrip uji isolasi RLS & RPC untuk `T02`–`T04`.
- **Provisioning & Deploy Config:**
  - `scripts/provision_demo_users.mjs`: script lokal membaca env tanpa hardcoded secret.
  - `vercel.json`: konfigurasi SPA rewrite untuk deep-link refresh.
- **Frontend Aplikasi (`src/`):**
  - Penghapusan jalur bypass prototipe G0 (`src/prototype/` dihapus).
  - `src/lib/supabase.ts`, `src/lib/errors.ts`, `src/types/domain.ts`.
  - `src/features/auth/` (`AuthContext.tsx`, `ProtectedRoute.tsx`, `LoginPage.tsx`, `ForbiddenPage.tsx`, `NotFoundPage.tsx`).
  - `src/features/employees/` (`AdminEmployeesPage.tsx`, `employeeService.ts`, `employeeSchemas.ts`).
  - `src/features/settings/SettingsPage.tsx` (ubah kata sandi & logout).
  - `src/features/dashboard/` (`AdminDashboardPage.tsx`, `EmployeeDashboardPage.tsx`), `src/features/common/ModulePendingPage.tsx`.

### Hasil Verifikasi Terukur (8 Des 2026)
- `npm run lint`: **PASS** (0 errors, 1 fast-refresh warning pada `AuthContext.tsx`).
- `npm run typecheck`: **PASS** (exit code `0`).
- `npm run test`: **PASS** (`2` test files, `9` tests passed — `tests/unit/format.test.ts` & `tests/unit/g1-auth-and-validation.test.tsx`).
- `npm run build`: **PASS** (exit code `0`, `dist/assets/index-*.js` 434.37 kB).
- Secret scan `src/` & `dist/`: **PASS** (0 kecocokan `SERVICE_ROLE` / `service_role`).

### Status Acceptance Criteria G1 (`T01`–`T05`) & Visual (`VQ-01`–`VQ-08`)
- **`T01`–`T05` Live Supabase Auth / REST / RLS:** **BLOCKED** — menunggu pembuatan project Supabase Free, pengisian `.env.local`, eksekusi migration `0001_g1_foundation.sql`, dan provisioning 5 akun demo oleh pemilik proyek. (Unit test guard & validasi lokal lulus; skrip SQL RLS siap dijalankan).
- **Visual Check Rendered (`VQ-06`/`VQ-07`):** **BLOCKED** — koneksi browser Chrome DevTools belum aktif (`DevToolsActivePort` tidak ditemukan) dan belum ada sesi login Supabase aktif untuk memeriksa `/admin/employees` secara live.
- **Kode Token & Anti-AI-Slop (`VQ-01`–`VQ-05`, `VQ-08`):** **PASS** pada tingkat kode sumber.
