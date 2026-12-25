# G15-B.4 — Scheduling & Versioned Revision Report (M07 & EXP-4)

- **Milestone:** G15-B.4 (Batch 2 & Batch 4)
- **Lingkungan:** Lokal terisolasi (`PI-HQ`, `PI-SG`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.
- **Migrasi:** [0031_g15b4_attendance_shift_reconciliation_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0031_g15b4_attendance_shift_reconciliation_hardening.sql)

## 1. Mekanisme Revisi Jadwal Berversi (`EXP-4`)

- **Composite Unique:** `uq_employee_schedules_id_company` pada `public.employee_schedules` (`id, company_id`).
- **Tabel Baru:** `public.employee_schedule_revisions` (RLS aktif, `company_id`, composite FK ke `employee_schedules` dan `employees`).
  - Status: `draft | published | superseded`.
  - Anti-draft ganda: partial unique index `uq_sched_rev_one_draft` pada `(company_id, employee_id, work_date)` WHERE `status = 'draft'`.
- **RPC:** `public.revise_employee_schedule_versioned(p_company_id, p_schedule_id, p_expected_version, p_new_shift_id, p_is_day_off, p_note)`:
  - Mengunci baris jadwal (`SELECT ... FOR UPDATE`).
  - Memeriksa **optimistic lock**: jika `employee_schedules.version <> p_expected_version`, melempar **`OPTIMISTIC_LOCK_CONFLICT_409`**.
  - Memvalidasi shift aktif & `company_id` sama (`CROSS_COMPANY_FORBIDDEN`).
  - Menghitung ulang jendela shift melalui `compute_shift_window_tz(...)` menggunakan timezone perusahaan aktual (termasuk overnight `22:00–06:00`).
  - Menandai revisi `published` lama sebagai `superseded`, menyimpan revisi baru, serta menaikkan `version` secara atomik **tanpa mengubah baris `attendances` historis**.

## 2. Bukti Verifikasi

| Kategori | Uji | Status | Hasil Aktual |
|---|---|---|---|
| SQL Acceptance (`0031`) | `T08_SCHEDULE_REVISION_OK` | **PASS** | `new_version=2`, `revision_no=1`, `status=published` |
| SQL Acceptance (`0031`) | `T09_SCHEDULE_OPTIMISTIC_LOCK_409` | **PASS** | Versi basi (`1` saat aktual `2`) ditolak `OPTIMISTIC_LOCK_CONFLICT_409` |
| SQL Acceptance (`0031`) | `T10_SCHEDULE_CROSS_CO_SHIFT_REJECTED` | **PASS** | Shift `PI-SG` pada jadwal `PI-HQ` ditolak `CROSS_COMPANY_FORBIDDEN` |
| Concurrency 2-Sesi | `C3_SCHED_OPT_LOCK_409` | **PASS** | 1 sesi commit (`version=2`), 1 sesi gagal `OPTIMISTIC_LOCK_CONFLICT_409` (0 lost update) |
| Browser E2E (Batch 4) | `J7_SCHEDULE_REVISION` | **PASS** | `new_ver=2`, `stale_409=true` |
| Visual QA 4 Viewport | `scheduling_{1440,1280,768,390}.png` | **PASS** | `0` horizontal overflow, palet **Prussian & Celadon** (`#13222E` sidebar, `#F4F7F6` canvas, tombol `+ Atur Jadwal Karyawan` `#2F6660`) |
