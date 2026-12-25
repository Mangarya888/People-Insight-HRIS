# G9 — SQL & Integration Test Execution Plan

> **Status Saat Ini:** Semua 11 file uji SQL berada di `supabase/tests/`, namun belum dapat dijalankan karena Docker Desktop, Supabase CLI, dan `psql` belum terpasang di lingkungan lokal (`BLOCKED`).

---

## 1. Inventaris Skrip Uji SQL Saat Ini

| Urutan | File Uji | Modul / Gate | Cakupan Utama yang Diuji | Isolasi Transaksi |
|---|---|---|---|---|
| 1 | `supabase/tests/g1_rls_acceptance.sql` | G1 Foundation | Profil, departemen, master karyawan, RLS dasar, nonaktifasi karyawan (`T01`–`T05`). | `BEGIN; ... ROLLBACK;` |
| 2 | `supabase/tests/g2_rls_acceptance.sql` | G2 ESS & Docs | Pembaruan profil sendiri, versioning dokumen privat, isolasi antar-karyawan (`T06`–`T09`). | `BEGIN; ... ROLLBACK;` |
| 3 | `supabase/tests/g3_rls_acceptance.sql` | G3 Attendance & Leave | Geofence server, check-in/out unik harian, izin dasar & batal izin (`T12`–`T17`). | `BEGIN; ... ROLLBACK;` |
| 4 | `supabase/tests/g4_rls_acceptance.sql` | G4 Payroll | Komponen gaji, generate draft, finalisasi & isolasi slip gaji (`T18`–`T22`). | `BEGIN; ... ROLLBACK;` |
| 5 | `supabase/tests/g5_rls_acceptance.sql` | G5 ETL & Analytics | Idempotensi ETL `attendance_daily_facts` & rekonsiliasi KPI (`T23`–`T26`). | `BEGIN; ... ROLLBACK;` |
| 6 | `supabase/tests/g6_manager_leave_acceptance.sql` | HRIS 2.0 Task 01 (G6+) | `manager_id`, cegah siklus 2/3-node, alur 2-tahap Manager→HR, fallback tanpa manajer, revisi/resubmit, eskalasi HR. | `BEGIN; ... ROLLBACK;` |
| 7 | `supabase/tests/g7_leave_policy_acceptance.sql` | HRIS 2.0 Task 04B (G7) | Jenis & kebijakan cuti berversi, anti-overlap assignment, akrual, FEFO sadar-tanggal, reversal, carry-forward `cf_out`/`cf_in`/`cf_exp`, RLS. | `BEGIN; ... ROLLBACK;` |
| 8 | `supabase/tests/g8_scheduling_acceptance.sql` | G8 Task 08B (Shifts) | Shift normal/fleksibel/overnight WITA, istirahat berbayar/tidak, rotasi 7/14/28 hari, jadwal bentrok & day-off, audit log immutable. | `BEGIN; ... ROLLBACK;` |
| 9 | `supabase/tests/g8_overtime_acceptance.sql` | G8 Task 08C (Overtime) | Tarif integer IDR, overlap `tstzrange`, 2-tahap Manager→HR, verifikasi absensi aktual, integrasi `overtime_auto` payroll draft vs final. | `BEGIN; ... ROLLBACK;` |
| 10 | `supabase/tests/g8_attendance_corrections_acceptance.sql` | G8 Task 08D (Corrections) | Lupa check-in/out & ubah jam, cegah duplikat pending, 2-tahap Manager→HR, shift malam WITA, log audit sebelum/sesudah, proteksi payroll final. | `BEGIN; ... ROLLBACK;` |
| 11 | `supabase/tests/g8_workforce_analytics_acceptance.sql` | G8 Task 08E (Analytics) | Guard `is_admin()`, eksklusi lembur/koreksi belum disetujui, cuti vs alpa, `NULL` jadwal historis, `get_my_workforce_summary`. | `BEGIN; ... ROLLBACK;` |

---

## 2. Matriks Eksekusi Terurut (Untuk Task 09B di Supabase Lokal)

Semua pengujian dijalankan **hanya** terhadap Supabase lokal (`127.0.0.1:54322`):

| Fase | Target | Kriteria Lulus |
|---|---|---|
| **Fase 1 — Clean Build** | Jalankan `0001` s.d. `0011` dari DB kosong (`supabase db reset` / urutan CLI lokal) | Exit `0`; seluruh tabel, trigger, constraint, ekstensi, fungsi, dan bucket terbentuk tanpa error. |
| **Fase 2 — G1–G5 Baseline Regression SQL** | `g1_rls_acceptance.sql` s.d. `g5_rls_acceptance.sql` via `psql -v ON_ERROR_STOP=1` | Semua script selesai dengan `ROLLBACK` tanpa `RAISE EXCEPTION` gagal. |
| **Fase 3 — G6 Manager Approval SQL** | `g6_manager_leave_acceptance.sql` | Seluruh asersi lolos dan transaksi di-rollback bersih. |
| **Fase 4 — G7 Leave Policy & Ledger SQL** | `g7_leave_policy_acceptance.sql` | Seluruh asersi lolos tanpa pelanggaran immutability, FEFO, atau carry-forward. |
| **Fase 5 — G8 Workforce Suite SQL** | `g8_scheduling_acceptance.sql` → `g8_overtime_acceptance.sql` → `g8_attendance_corrections_acceptance.sql` → `g8_workforce_analytics_acceptance.sql` | Keempat skrip mencetak pesan `PASSED` dan selesai tanpa error. |
| **Fase 6 — Frontend Unit Regression** | `npm run lint && npm run typecheck && npm run test && npm run build` | Exit `0` di seluruh pemeriksaan. |

---

## 3. Celah Pengujian yang Belum Tercakup oleh Skrip Single-Session

Audit skrip SQL saat ini mengidentifikasi **4 skenario tambahan** yang harus dibuat/diverifikasi khusus di fase integrasi lokal (`Task 09B` / `Task 09C`) karena sifatnya melampaui transaksi single-session `BEGIN; ... ROLLBACK;`:

1. **Uji Konkurensi Multi-Sesi Nyata (2+ Koneksi `psql` Paralel):**
   - Pembaruan `employees.manager_id` paralel yang berpotensi membentuk siklus (`pg_advisory_xact_lock` serialisasi hierarki).
   - Persetujuan akhir cuti vs check-in absensi secara bersamaan (`att_leave:{employee_id}`).
   - Pengajuan/persetujuan lembur atau koreksi absensi paralel dengan `finalize_payroll` (`payroll:{period_id}`).
   - Eksekusi ganda `admin_run_leave_accrual` dan `admin_run_leave_carry_forward` secara paralel.
2. **Integrasi Storage Upload & Signed URL Nyata:**
   - Skrip SQL memverifikasi policy tabel `storage.objects`, tetapi upload file nyata + pembatasan MIME/ukuran (1–2 MB) + verifikasi signed URL 60 detik lintas akun perlu diuji melalui Supabase Storage API lokal pada aplikasi web atau skrip klien lokal.
3. **Seed & UAT 5 Akun Demo Lengkap terhadap Backend Lokal:**
   - `seed.sql` dan `seed_historical_demo.sql` perlu diuji di stack lokal setelah 5 akun demo lokal dibuat (`supabase/seed`), lalu diverifikasi lintas UI Admin, Manager, dan Employee.
4. **Pemeriksaan Skema `btree_gist` & Bucket `leave-evidence`:**
   - Memastikan `leave-evidence` bucket dan `btree_gist` operator class berjalan mulus saat migrasi `0001`→`0011` dieksekusi dari awal di Supabase lokal (perhatikan: `0003` menggunakan `leave-evidence`; verifikasi eksistensi row bucket di `0003` vs `0006` saat dry run `0001`→`0011`).
