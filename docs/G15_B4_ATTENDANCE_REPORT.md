# G15-B.4 — Attendance & Reconciliation Report (M05, M08 & DEF-G15B4-01)

- **Milestone:** G15-B.4 (Batch 2 & Batch 4)
- **Lingkungan:** Lokal terisolasi (`PI-HQ: Asia/Makassar`, `PI-SG: Asia/Singapore`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.
- **Migrasi:** [0031_g15b4_attendance_shift_reconciliation_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0031_g15b4_attendance_shift_reconciliation_hardening.sql)

## 1. Penutupan `DEF-G15B4-01` & Hardening `M05`

- **Akar masalah:** `record_check_in` dan `record_check_out` sebelumnya men-hardcode `'Asia/Makassar'` sehingga karyawan `PI-SG` (`Asia/Singapore`) dievaluasi dengan zona waktu yang salah.
- **Perbaikan aditif (`0031`):**
  - Helper `public.get_company_timezone(p_company_id uuid)` membaca `public.companies.timezone` tervalidasi terhadap `pg_timezone_names` dengan fallback aman `'Asia/Makassar'`.
  - Helper `public.compute_shift_window_tz(date, time, time, boolean, text)` untuk menghitung jendela shift (termasuk overnight `22:00–06:00` lintas hari) pada zona waktu entitas; `compute_shift_window_wita` tetap dipertahankan demi backward compatibility.
  - Kolom aditif `early_leave_minutes` & `overtime_minutes` (`integer NOT NULL DEFAULT 0 CHECK (>= 0)`) pada `public.attendances`.
  - `record_check_in` & `record_check_out` (signature 4-arg tetap sama): menggunakan `v_tz`, memeriksa `attendance_locked_periods`, menggunakan advisory lock `pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text))`, menolak karyawan nonaktif (`ACCOUNT_INACTIVE`), dan menghitung `worked_minutes`, `early_leave_minutes`, serta `overtime_minutes`.

## 2. Rekonsiliasi & Locked Period Snapshot (`M08` + `EXP-4` Bag. 2)

- **Tabel `public.attendance_reconciliation_batches`:**
  - `UNIQUE (company_id, idempotency_key)` untuk idempotent replay.
  - `CHECK chk_recon_batch_invariant`: **`total_rows = accepted_rows + duplicate_rows + rejected_rows`**.
- **Tabel `public.attendance_locked_periods`:**
  - GiST exclusion anti-overlap `ex_locked_periods_no_overlap` per `company_id`.
  - Menyimpan `snapshot_hash` SHA-256 deterministik, `attendance_count`, `total_worked_minutes`, `total_late_minutes`, `total_overtime_minutes`.
- **Tabel `public.post_lock_adjustment_queue`:**
  - Antrean terpisah (`queued | approved | rejected | applied_next_period`) agar periode terkunci & payroll finalized tidak termutasi langsung.
- **RPC:** `reconcile_attendance_batch(...)`, `lock_attendance_period(...)`, `queue_post_lock_adjustment(...)`.

## 3. Bukti Verifikasi

| Kategori | Uji | Status | Bukti Aktual |
|---|---|---|---|
| SQL Acceptance (`0031`) | `T01_COMPANY_TIMEZONE_RESOLUTION` | **PASS** | `hq=Asia/Makassar sg=Asia/Singapore fallback=Asia/Makassar` |
| SQL Acceptance (`0031`) | `T02_OVERNIGHT_WINDOW_TZ` | **PASS** | `22:00–06:00` di `Asia/Singapore`: durasi `8.0000` jam (`14:00Z → 22:00Z`) |
| SQL Acceptance (`0031`) | `T11_RECON_INVARIANT_EXACT` | **PASS** | `total=3`, `accepted=1`, `duplicate=1`, `rejected=1`, `invariant_ok=true` |
| SQL Acceptance (`0031`) | `T12_RECON_IDEMPOTENT_REPLAY` | **PASS** | `replayed=true`, `total_rows=3` (0 duplikat) |
| SQL Acceptance (`0031`) | `T13_LOCKED_PERIOD_SNAPSHOT` | **PASS** | `attendance_count=1`, `total_worked_minutes=480`, `snapshot_hash` SHA-256 (64 hex) |
| SQL Acceptance (`0031`) | `T14_LOCKED_PERIOD_BLOCKS_WRITE` | **PASS** | `rejected_rows=1` (`PERIOD_LOCKED`) |
| SQL Acceptance (`0031`) | `T15_POST_LOCK_QUEUE_OK` | **PASS** | `status=queued` di tabel terpisah |
| Browser E2E (Batch 4) | `J2`, `J3`, `J5`, `J8`, `J11` | **PASS** | Normal `540m`, late `25m`, koreksi `approved_count=1`, konflik cuti `LEAVE_CONFLICT`, overnight `480m` |
| Authenticated API | `B2-SEC-02/03/05/06/10` | **PASS** | Timezone `HQ`/`SG` tepat; `P4`/`P1`/`P7` ditolak di luar scope; spoof foto ditolak `FORBIDDEN` |
