# G8 Release Readiness & Migration Deployment Plan (G7 + G8)

Dokumen ini merupakan panduan resmi penerapan paket migrasi tertunda (`0007` s.d. `0011`) ke lingkungan database Supabase setelah pemilik siap melakukan jendela rilis dan backup database.

> **PERINGATAN KONDISI SAAT INI:** Pemilik hanya memiliki satu instance Supabase (produksi). Jangan menjalankan skrip uji `supabase/tests/*` yang bersifat *write-based* langsung ke database produksi tanpa persetujuan eksplisit, backup terverifikasi, serta rencana pembersihan/rollback data uji. Sebaiknya buat *Supabase free branch/staging project* sementara bila tersedia sebelum menerapkan ke produksi.

---

## 1. Urutan Penerapan Migrasi Wajib

Migrasi **harus** dijalankan berurutan sesuai nomor versi karena memiliki ketergantungan *foreign key*, enum, dan *advisory lock* lintas modul:

1. Baseline sudah terpasang: `0001_g1_foundation.sql` s.d. `0006_manager_hierarchy_leave_approval.sql`
2. **G7 — Kebijakan & Saldo Cuti:** `supabase/migrations/0007_advanced_leave_management.sql`
3. **G8 Task 08B — Shift & Penjadwalan Kerja:** `supabase/migrations/0008_g8_shifts_scheduling.sql`
4. **G8 Task 08C — Manajemen Lembur & Integrasi Payroll:** `supabase/migrations/0009_g8_overtime.sql`
5. **G8 Task 08D — Koreksi Absensi:** `supabase/migrations/0010_g8_attendance_corrections.sql`
6. **G8 Task 08E — Analitik Tenaga Kerja Terpadu:** `supabase/migrations/0011_g8_workforce_analytics.sql`

---

## 2. Ketergantungan Antar-Migrasi & Ekstensi

| Migrasi | Prasyarat Migrasi | Ekstensi / Bucket Storage | Objek Kunci Baru |
|---|---|---|---|
| `0007` | `0001`–`0006` | `btree_gist` (diciptakan idempotent di `0007` via `CREATE EXTENSION IF NOT EXISTS`) | `leave_types`, `leave_policies`, `leave_policy_eligibilities`, `employee_leave_policies`, `leave_balance_ledger`, `leave_balance_allocations`, `leave_balance_allocation_reversals`, kolom snapshot pada `leave_requests` |
| `0008` | `0007` (ketergantungan `employees`, `office_locations`, `payroll_periods`, lock namespace `att_leave:*`) | Tidak ada bucket baru | `workforce_policies`, `shifts`, `shift_templates`, `shift_template_slots`, `employee_schedules`, `schedule_change_logs`, perpanjangan `attendances` untuk shift malam |
| `0009` | `0008` & `0004` (`payroll_records`, `payroll_periods`, `employees.manager_id`) | Tidak ada bucket baru | `overtime_policies`, `overtime_requests`, `overtime_approval_logs`, `payroll_records.overtime_auto`, `payroll_records.overtime_manual_adjustment` |
| `0010` | `0008` & `0004` (`attendances`, `employee_schedules`, `payroll_periods`) | Bucket privat `correction-evidence` (`<= 2 MB`, JPG/PNG/PDF) | `attendance_correction_requests`, `attendance_correction_logs` |
| `0011` | `0005` & `0008`–`0010` | Tidak ada bucket baru | Ekstensi kolom `attendance_daily_facts`, `refresh_attendance_facts`, `get_workforce_analytics`, `get_my_workforce_summary` |

---

## 3. Kompatibilitas Data & Perubahan RPC

- **Kompatibilitas Historis G1–G6:**
  - Data `leave_requests` lama dipetakan oleh `0007` ke `leave_types` sistem (`annual_leave`, `sick`, `permission`) tanpa memotong saldo retrospektif. Permohonan `pending` legacy memerlukan HR memasang snapshot kebijakan (`admin_attach_leave_policy_snapshot`) sebelum persetujuan akhir.
  - Karyawan tanpa `employee_schedules` tetap menggunakan jadwal default `office_locations` (Senin–Jumat WITA).
  - Record `payroll_records` yang sudah `finalized` tidak pernah dihitung ulang secara retrospektif oleh `0009` atau `0010`; `overtime_manual_adjustment` pada periode lama disinkronkan aman tanpa mengubah nilai `overtime`/`gross`/`net` final.
- **RPC Penting yang Mengalami Ekstensi / Pembaruan:**
  - `check_in_attendance` & `check_out_attendance` (`0008`) — mempertahankan kompatibilitas signature lama sambil menambahkan dukungan shift terjadwal & shift malam lintas tengah malam WITA.
  - `generate_payroll` (`0009`) — menjumlahkan lembur berstatus `approved` secara deterministik (`overtime_auto`) ke periode payroll draft tanpa menghitung ulang dua kali.
  - `refresh_attendance_facts` (`0011`) — mempertahankan nama & argumen `(p_start_date, p_end_date)` sambil mengisi kolom `shift_id`, `is_scheduled_day`, `scheduled_minutes`, `actual_minutes`, dan `overtime_minutes`.

---

## 4. Prasyarat Backup Sebelum Rilis

1. Buka **Supabase Dashboard → Database → Backups** (atau ekspor manual `pg_dump --schema-only` & `pg_dump --data-only` jika CLI tersedia).
2. Pastikan tersedia titik pemulihan (*restore point* atau backup lokal penuh) sebelum menjalankan `0007`.
3. Verifikasi hak akses ekstensi `btree_gist` di schema `public`/`extensions` pada proyek Supabase target.
4. Uji aplikasi `0007` s.d. `0011` satu per satu di SQL Editor Supabase dan pastikan setiap file selesai tanpa error.

---

## 5. Urutan Pengujian Acceptance SQL (Pada Environment Uji Terisolasi)

> Jalankan skrip berikut **hanya** pada database staging/dev/test terisolasi (bukan produksi langsung), karena skrip menguji insert, update, penolakan RLS, dan rollback:

1. `supabase/tests/g6_manager_leave_acceptance.sql`
2. `supabase/tests/g7_leave_policy_acceptance.sql`
3. `supabase/tests/g8_scheduling_acceptance.sql`
4. `supabase/tests/g8_overtime_acceptance.sql`
5. `supabase/tests/g8_attendance_corrections_acceptance.sql`
6. `supabase/tests/g8_workforce_analytics_acceptance.sql`

---

## 6. Smoke Test Pasca-Migrasi (Read-Only / Aman untuk Produksi)

Setelah migrasi `0007`–`0011` terpasang di database target dan kode frontend ter-build:

1. **Verifikasi Eksistensi Tabel & RPC:**
   - Cek di SQL Editor bahwa tabel baru ada dan `rowsecurity = true` (`relrowsecurity`) pada semua tabel bisnis baru.
   - Cek `get_workforce_analytics(current_date - 7, current_date, NULL)` dengan akun Admin mengembalikan JSON valid tanpa error.
   - Cek `get_my_workforce_summary(current_date - 7, current_date)` dengan akun Karyawan mengembalikan ringkasan pribadi; memanggil `get_workforce_analytics` sebagai Karyawan harus memunculkan error `FORBIDDEN`.
2. **Verifikasi Storage Bucket:**
   - Pastikan bucket `correction-evidence` berstatus `public = false` (`privat`) dengan batas ukuran file aktif.
3. **Smoke Test UI 5 Akun Demo:**
   - Login HR Admin → cek `/admin/leave-management`, `/admin/workforce-scheduling`, `/admin/overtime`, `/admin/attendance-corrections`, `/admin/workforce-analytics`.
   - Login Employee → cek `/employee/leaves` (saldo & buku besar), `/employee/attendance` (jadwal shift aktif), `/employee/overtime`, `/employee/attendance-corrections`.

---

## 7. Rencana Rollback / Pemulihan

- Karena `0007`–`0011` bersifat **aditif** kecuali perluasan fungsi RPC `check_in_attendance`, `check_out_attendance`, `generate_payroll`, `create_leave_request`, `resubmit_leave_request`, `review_leave_request`, dan `refresh_attendance_facts`:
  - Jika terjadi kegagalan selama penerapan salah satu migrasi SQL, hentikan urutan berikutnya, pulihkan **database backup pra-rilis** yang diambil di Bagian 4, dan jangan menjalankan `vercel --prod` sebelum fungsi RPC & skema cocok 100% dengan frontend.
  - Jangan menggunakan `DROP FUNCTION ... CASCADE` saat rollback manual di produksi karena berisiko menjatuhkan dependensi policy atau trigger.
