# G13B Implementation Notes — Organization Structure & Cross-Department Assignments

## 1. Ketergantungan Database
- Migrasi `0012_g13b_organization_structure.sql` bergantung **hanya** pada tabel dan fungsi fondasi baseline `0001`–`0006` (`profiles`, `departments`, `employees`, `office_locations`, `is_admin()`, `is_active_employee()`, `current_employee_id()`, `today_wita()`, `set_updated_at()`), serta `btree_gist` (`CREATE EXTENSION IF NOT EXISTS btree_gist;` disertakan idempotent di `0012`).
- Tidak ada ketergantungan pada objek migrasi `0007`–`0011` kecuali pengecekan aman opsional `to_regclass('public.payroll_periods') IS NOT NULL` untuk melindungi periode payroll yang sudah `finalized` dari perubahan penugasan utama mundur.

## 2. Kontrak RPC (`0012`)
Semua RPC menggunakan `SECURITY DEFINER`, `SET search_path = ''`, pengecekan eksplisit `auth.uid()` + `public.is_admin()`, serta hanya di-grant ke `authenticated` (dengan `REVOKE ALL FROM PUBLIC, anon`):
- `admin_upsert_business_unit(...)`
- `admin_upsert_branch(...)` — opsional menghubungkan ke `office_locations.id` tanpa mengubah index singleton aktif (`idx_office_locations_singleton_active`).
- `admin_upsert_department_hierarchy(...)` — menggunakan lock `pg_advisory_xact_lock(hashtext('department_hierarchy'))` & CTE rekursif untuk mencegah siklus induk-anak departemen.
- `admin_upsert_job_grade(...)`
- `admin_upsert_job_position(...)`
- `admin_assign_employee(...)` — mendukung `primary`, `secondary`, `acting`; mengunci per karyawan (`employee_org:{employee_id}`), menolak `acting` tanpa tanggal akhir, mencegah overlap `primary` via exclusion constraint `emp_assign_single_active_primary`, serta menyinkronkan kolom legacy `employees` jika penugasan `primary` berlaku hari ini WITA.
- `admin_end_employee_assignment(...)` — menetapkan `effective_to` tanpa menghapus histori dan menjaga agar karyawan aktif tidak kehilangan seluruh penugasan `primary`.
- `admin_upsert_reporting_line(...)` — menggunakan lock `pg_advisory_xact_lock(hashtext('employee_hierarchy'))` yang sama dengan `0006`, memvalidasi anti-self dan anti-siklus `solid`/`dotted`, serta menyinkronkan `employees.manager_id`.
- `admin_get_organization_tree(...)` — mengembalikan struktur organisasi + ringkasan non-PII (tidak mengembalikan `nik_demo`, `phone`, `address`, `birth_date`, `emergency_contact`, atau komponen gaji).
- `admin_get_employee_assignment_history(...)` — admin-only, mencegah kebocoran riwayat lintas-karyawan.

## 3. Backward Compatibility
- Kolom `employees.department_id`, `employees.position`, dan `employees.manager_id` tetap dipertahankan dan disinkronkan secara atomik ketika penugasan `primary` / garis `solid` yang aktif hari ini WITA diubah melalui G13B.
- Seluruh signature RPC `0001`–`0011` (termasuk `admin_upsert_employee`) tidak diubah atau dihapus.
- Backfill awal pada `0012` memindahkan data `employees` & `manager_id` yang sudah ada ke `employee_assignments` dan `reporting_lines` secara idempotent.

## 4. Keterbatasan & Prasyarat Verifikasi Manual
- Migrasi `0012` dan `supabase/tests/g13b_organization_acceptance.sql` **belum dijalankan** ke database PostgreSQL/Supabase nyata karena database uji lokal belum terpasang dan produksi tidak disentuh.
- Pengaturan Role/Permission (`G13C`), Approval Matrix (`G13D`), serta Multi-Company & relaksasi singleton geofence (`Future`) sengaja ditunda sesuai batas scope `G13B`.
