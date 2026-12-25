# G9 — Migration Inventory & Clean-Build Audit (`0001`–`0011`)

> **Tanggal Audit:** 19 Desember 2026 | **Ruang Lingkup:** `supabase/migrations/0001_g1_foundation.sql` s.d. `0011_g8_workforce_analytics.sql`  
> **Kebijakan Task 09A:** Audit statis baca-saja; **tidak ada** file migrasi yang dimodifikasi atau dieksekusi pada tahap ini.

---

## 1. Inventaris Lengkap Migrasi (`0001`–`0011`)

| Urutan | File Migrasi | Ekstensi | Tabel Dibuat / Diubah | Fungsi / RPC Utama | RLS Enable | Trigger | Storage Bucket |
|---|---|---|---|---|---|---|---|
| 01 | `0001_g1_foundation.sql` | `pgcrypto` | **Buat:** `profiles`, `departments`, `employees`, `office_locations` | `set_updated_at`, `handle_new_user`, `today_wita`, `is_admin`, `current_employee_id`, `is_active_employee`, `get_my_session_context`, `admin_list_provisioned_profiles`, `admin_upsert_department`, `admin_upsert_employee` (9 arg), `admin_set_employee_status` | 4 tabel | 4 (`trg_*_updated_at`, `on_auth_user_created`) | — |
| 02 | `0002_g2_ess_documents.sql` | — | **Buat:** `employee_documents` | `update_my_profile`, `register_document`, `review_document`, `get_my_summary` | 1 tabel + storage | — | `employee-documents` (privat) |
| 03 | `0003_g3_attendance_leave.sql` | — | **Buat:** `attendances`, `leave_requests` | `haversine_distance_m`, `admin_set_office`, `record_check_in` (4 arg), `record_check_out` (4 arg), `create_leave_request` (5 arg), `cancel_leave_request` (1 arg), `review_leave_request` (3 arg) | 2 tabel + storage | 2 (`trg_attendances_updated_at`, `trg_leave_requests_updated_at`) | `attendance-photos` (privat) |
| 04 | `0004_g4_payroll.sql` | — | **Buat:** `salary_components`, `payroll_periods`, `payroll_records` | `employee_has_finalized_payslip`, `admin_set_salary_component`, `generate_payroll` (1 arg), `update_payroll_draft` (4 arg), `finalize_payroll` (1 arg), `mark_payroll_paid`, `get_my_payslips` | 3 tabel | 3 (`trg_*_updated_at`) | — |
| 05 | `0005_g5_etl_analytics.sql` | — | **Buat:** `attendance_daily_facts`, `etl_runs` | `import_employee_rows`, `refresh_attendance_facts` (2 arg), `get_hr_analytics`, `get_hr_report` | 2 tabel | — | — |
| 06 | `0006_manager_hierarchy_leave_approval.sql` | — | **Buat:** `leave_approval_logs` <br>**Ubah:** `employees` (`manager_id`), `leave_requests` | `prevent_leave_log_mutation`, `admin_upsert_employee` (10 arg + `p_manager_id`), `create_leave_request`, `manager_review_leave_request`, `resubmit_leave_request`, `cancel_leave_request`, `review_leave_request`, `admin_escalate_leave_to_hr`, `get_manager_leave_requests`, `get_leave_approval_logs` | 1 tabel + storage policy | `trg_leave_approval_logs_immutable` | (perluasan policy `leave-evidence` dari `0003`) |
| 07 | `0007_advanced_leave_management.sql` | `btree_gist` | **Buat:** `leave_types`, `leave_policies`, `leave_policy_eligibilities`, `employee_leave_policies`, `leave_balance_ledger`, `leave_balance_allocations`, `leave_balance_allocation_reversals` <br>**Ubah:** `leave_requests`, `attendance_daily_facts` | Engine buku besar FEFO (`leave_working_dates`, `count_leave_working_days`, `admin_upsert_leave_type`, `admin_upsert_leave_policy`, `admin_assign_employee_leave_policy`, `admin_attach_leave_policy_snapshot`, `admin_adjust_leave_balance`, `admin_reverse_leave_deduction`, `admin_run_leave_accrual`, `admin_run_leave_carry_forward`, `admin_expire_leave_balances`, `get_my_leave_balances`, `get_employee_leave_ledger`, plus pembaruan `create_leave_request`, `resubmit_leave_request`, `review_leave_request`) | 7 tabel | 12 trigger immutability, guard & validasi | — |
| 08 | `0008_g8_shifts_scheduling.sql` | — | **Buat:** `workforce_policies`, `shifts`, `shift_templates`, `shift_template_slots`, `employee_schedules`, `schedule_change_logs` <br>**Ubah:** `attendances` | `prevent_schedule_log_mutation`, `compute_shift_window_wita`, `admin_upsert_workforce_policy`, `admin_upsert_shift`, `admin_upsert_shift_template`, `internal_upsert_employee_schedule`, `admin_assign_employee_schedule`, `admin_generate_schedules_from_template`, pembaruan `record_check_in` & `record_check_out` | 6 tabel | 5 trigger (`updated_at` & log immutable) | — |
| 09 | `0009_g8_overtime.sql` | `btree_gist` | **Buat:** `overtime_policies`, `overtime_requests`, `overtime_approval_logs` <br>**Ubah:** `payroll_records` | `prevent_overtime_log_mutation`, `round_overtime_minutes`, `compute_verified_overtime`, `admin_upsert_overtime_policy`, `create_overtime_request`, `resubmit_overtime_request`, `cancel_overtime_request`, `manager_review_overtime_request`, `review_overtime_request`, `get_manager_overtime_requests`, `get_overtime_approval_logs`, pembaruan `generate_payroll`, `update_payroll_draft`, `finalize_payroll` | 3 tabel | 3 trigger (`updated_at` & log immutable) | — |
| 10 | `0010_g8_attendance_corrections.sql` | — | **Buat:** `attendance_correction_requests`, `attendance_correction_logs` <br>**Ubah:** `attendances` | `prevent_correction_log_mutation`, `create_attendance_correction_request`, `resubmit_attendance_correction_request`, `cancel_attendance_correction_request`, `manager_review_attendance_correction`, `review_attendance_correction`, `get_manager_attendance_corrections`, `get_attendance_correction_logs` | 2 tabel + storage | 2 trigger (`updated_at` & log immutable) | `correction-evidence` (privat) |
| 11 | `0011_g8_workforce_analytics.sql` | — | **Ubah:** `attendance_daily_facts` | Pembaruan `refresh_attendance_facts`, `get_workforce_analytics`, `get_my_workforce_summary` | (mewarisi RLS admin-only dari `0005`) | — | — |

---

## 2. Audit Dependensi & Kompatibilitas

### A. Penomoran & Urutan Eksekusi
- Penomoran `0001` s.d. `0011` berurutan tanpa celah atau bentrok nomor.
- Ketergantungan tabel antar-migrasi terurut rapi dari fondasi (`0001`) → ESS (`0002`) → Absensi/Izin (`0003`) → Payroll (`0004`) → Facts/ETL (`0005`) → Hierarki Manajer (`0006`) → Buku Besar Cuti (`0007`) → Shift/Jadwal (`0008`) → Lembur & Payroll (`0009`) → Koreksi Absensi (`0010`) → Analitik Tenaga Kerja (`0011`).

### B. Ekstensi PostgreSQL
- `pgcrypto` diaktifkan secara idempotent (`CREATE EXTENSION IF NOT EXISTS pgcrypto`) di `0001`.
- `btree_gist` diaktifkan secara idempotent (`CREATE EXTENSION IF NOT EXISTS btree_gist`) di `0007` (dipakai untuk exclusion constraint `employee_leave_policies` & anti-overlap) dan diulang aman di `0009` (untuk anti-overlap `overtime_requests`).

### C. Kompatibilitas Signature RPC & Pencegahan Overload Ambigu
- **`DROP FUNCTION ... CASCADE`:** `0` kemunculan di seluruh migrasi `0001`–`0011`.
- **`admin_upsert_employee` (`0006`):** Menjatuhkan signature lama 9-arg secara eksplisit tanpa `CASCADE` lalu membuat signature 10-arg dengan `p_manager_id uuid DEFAULT NULL`, menjaga kompatibilitas pemanggilan 9-arg maupun 10-arg.
- **RPC dengan Signature Identik Saat Diperbarui (`CREATE OR REPLACE FUNCTION`):**
  - `create_leave_request` (5 arg), `resubmit_leave_request` (6 arg), `review_leave_request` (3 arg), `cancel_leave_request` (1 arg) konsisten lintas `0003` → `0006` → `0007`.
  - `record_check_in` (4 arg) & `record_check_out` (4 arg) konsisten lintas `0003` → `0008`.
  - `generate_payroll` (1 arg), `update_payroll_draft` (4 arg), `finalize_payroll` (1 arg) konsisten lintas `0004` → `0009`.
  - `refresh_attendance_facts` (2 arg) konsisten lintas `0005` → `0011`.

### D. Kompatibilitas Payroll & Konsistensi Foreign Key
- Seluruh record `payroll_records` yang berstatus `finalized` dilindungi oleh lock periode (`payroll_periods`) dan pengecekan eksplisit pada `0008` (perubahan jadwal hari lampau), `0009` (lembur & update draft), dan `0010` (koreksi absensi).
- Log audit (`leave_approval_logs`, `schedule_change_logs`, `overtime_approval_logs`, `attendance_correction_logs`) dan buku besar saldo (`leave_balance_ledger`, `leave_balance_allocations`, `leave_balance_allocation_reversals`) menggunakan *foreign key* non-destruktif serta trigger pencegahan `UPDATE`/`DELETE` langsung.

### E. Penilaian Kemungkinan Bangun Bersih dari `0001`
- **Kesimpulan Audit Statis:** Bangun bersih (*clean build*) dari `0001` hingga `0011` **layak secara struktural**, dengan **dua syarat runtime wajib**:
  1. **Target engine harus berupa Supabase Postgres stack** (bukan PostgreSQL kosongan tanpa Supabase Auth/Storage), karena migrasi `0001`, `0002`, `0003`, `0006`, dan `0010` mereferensikan skema platform `auth.users`, `storage.buckets`, `storage.objects`, serta role Supabase (`authenticated`, `anon`, `service_role`).
  2. **Hal yang wajib diverifikasi saat eksekusi aktual di Task 09B:** Resolusi skema `btree_gist` (apakah `extensions` atau `public` saat `CREATE EXTENSION IF NOT EXISTS btree_gist` di container Supabase lokal) serta ketersediaan bucket storage (`leave-evidence` pada `0003` vs `0006` jika `0003` memakainya). Perhatikan bahwa jika ditemukan hambatan runtime saat bangun bersih di Task 09B, perbaikan migrasi harus ditangani terkontrol sesuai persetujuan pemilik.
