# PeopleInsight — Integrated HRIS & People Analytics

> **Manage People. Understand Data.**  
> Aplikasi web HRIS & People Analytics akademik nonkomersial dengan anggaran infrastruktur **Rp0**.

---

## Ringkasan Fitur & Stack

- **Frontend:** React 19, Vite, strict TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, jsPDF, Zod, `@fontsource/inter`.
- **Backend (Rp0):** Supabase Free (Auth, PostgreSQL, Row Level Security, SQL RPC `SECURITY DEFINER`, 3 private Storage buckets).
- **Data Engineering Lokal:** SQL batch ETL (`attendance_daily_facts`, `etl_runs`) + Python 3 & Pandas lokal (`scripts/generate_demo_data.py`, `scripts/validate_csv.py`).
- **Hosting (Rp0):** Vercel Hobby (`vercel.json` SPA rewrite).
- **Desain:** Forest Green & Warm Ivory (`#1C3829`, `#426B4D`, `#A3B881`, `#E5EDDA`, `#F7F6F0`), Bahasa Indonesia, zona waktu `Asia/Makassar` (WITA), mata uang `IDR` integer.

## Modul Aplikasi

| Gate | Modul | Rute Utama |
|---|---|---|
| **G1** | Auth, Role Guard, Master Karyawan & Departemen | `/login`, `/admin/employees`, `/admin/settings`, `/employee/settings` |
| **G2** | Employee Self-Service & Dokumen Privat (`SAMPLE`) | `/employee/profile`, `/admin/documents` |
| **G3** | Smart Attendance (GPS + Kamera) & Pengajuan Izin | `/employee/attendance`, `/admin/attendance`, `/employee/leaves`, `/admin/leaves` |
| **HRIS 2.0** | Hierarki atasan, approval izin bertahap, kebijakan & saldo cuti | `/employee/leaves`, `/admin/leaves`, `/admin/leave-management` |
| **G4** | Simple Payroll (Simulasi) & Slip PDF (`jsPDF`) | `/admin/payroll`, `/employee/payroll` |
| **G5** | Import CSV, Pipeline ETL, Analitik & Laporan Aman | `/admin/dashboard`, `/admin/analytics`, `/admin/data` |

## Setup Lokal

1. **Instal dependensi:**
   ```powershell
   npm ci
   ```
2. **Konfigurasi environment:**
   Salin `.env.example` menjadi `.env.local` dan isi `VITE_SUPABASE_URL` serta `VITE_SUPABASE_PUBLISHABLE_KEY` dari **Supabase Dashboard -> Project Settings -> API**. *(Jangan pernah memasukkan `service_role` key ke `.env.local` atau Git).*
3. **Terapkan migration SQL berurutan pada project yang benar:**
   Untuk database baru, jalankan pada project development/test terlebih dahulu; untuk database yang sudah berisi data, verifikasi status migration dan jangan mengulang migration yang telah diterapkan.
   - `supabase/migrations/0001_g1_foundation.sql`
   - `supabase/migrations/0002_g2_ess_documents.sql`
   - `supabase/migrations/0003_g3_attendance_leave.sql`
   - `supabase/migrations/0004_g4_payroll.sql`
   - `supabase/migrations/0005_g5_etl_analytics.sql`
   - `supabase/migrations/0006_manager_hierarchy_leave_approval.sql`
   - `supabase/migrations/0007_advanced_leave_management.sql`
   Verifikasi acceptance SQL pada database development/test sebelum memakai fitur HRIS 2.0. Jangan jalankan skrip acceptance atau migration uji pada production.
   - Opsional data awal & histori Nov 2026: `supabase/seed.sql` dan `supabase/seed_historical_demo.sql`.
4. **Provisioning 5 akun demo (1 Admin + 4 Employee):**
   Matikan public sign-up di Supabase Authentication, lalu ikuti panduan pada `scripts/provision_demo_users.mjs` atau buat langsung via Supabase Dashboard.
5. **Jalankan aplikasi & verifikasi lokal:**
   ```powershell
   npm run dev
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```
6. **Alat Data Engineering Python lokal (opsional):**
   ```powershell
   python scripts/generate_demo_data.py
   python scripts/validate_csv.py
   ```

## Dokumen Terkait
- [PRD_PeopleInsight.md](docs/PRD_PeopleInsight.md)
- [UI_UX.md](docs/UI_UX.md)
- [IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)
- [DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md)
- [ERD.md](docs/ERD.md)
- [TEST_REPORT.md](docs/TEST_REPORT.md)
- [DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [ACADEMIC_OUTLINE.md](docs/ACADEMIC_OUTLINE.md)
- [PROGRESS.md](docs/PROGRESS.md)
