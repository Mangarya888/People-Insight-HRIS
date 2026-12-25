# G15-B.4 — PostgreSQL 2-Session Concurrency Report (Scope L)

- **Milestone:** G15-B.4 (Batch 2)
- **Lingkungan:** PostgreSQL lokal `127.0.0.1:54322` (`supabase_db_PeopleInsight`), 2 koneksi paralel nyata (`psql`) + sampling langsung `pg_locks` dan `pg_stat_activity` (`wait_event_type = 'Lock'`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.
- **Hasil Akhir:** **`8/8 PASS`** — `0` duplicate attendance, `0` lost update, `0` unhandled deadlock, `0` cross-company leak.

## Tabel Bukti Konkurensi (`C1–C8`)

| Skenario | Mekanisme Penguncian | Bukti `pg_locks` / `waiting` | Hasil Aktual | Status |
|---|---|---|---|---|
| **C1** Duplicate check-in bersamaan | `pg_advisory_xact_lock(hashtext('att_leave:' \|\| emp_id))` + unique `(employee_id, work_date)` | `1\|advisory:ExclusiveLock` (`waiting=1`) | `rows=1`, `codes=0/3` (1 diterima, 1 ditolak duplicate) | **PASS** |
| **C2** Duplicate check-out bersamaan | Row lock `FOR UPDATE` + filter `check_out_at IS NULL` | `1\|transactionid:ShareLock` (`waiting=1`) | `worked_minutes=540` (0 lost update) | **PASS** |
| **C3** Concurrent schedule revision | `FOR UPDATE` + optimistic lock `version` | serialized row lock | `409=true` (1 sukses ke `v2`, 1 `OPTIMISTIC_LOCK_CONFLICT_409`) | **PASS** |
| **C4** Concurrent attendance correction | Row lock `FOR UPDATE` | `1\|transactionid:ShareLock` (`waiting=1`) | `no_deadlock=true` | **PASS** |
| **C5** Employee transfer vs check-in | Row lock `employees` + advisory lock `att_leave` | serialized | `codes=0/0` (0 deadlock) | **PASS** |
| **C6** Offboarding vs check-in | Row lock `FOR UPDATE` / `FOR SHARE` | serialized (teramati `transactionid:ShareLock` pada run awal) | `serialized_clean=true` | **PASS** |
| **C7** Leave approval vs reconciliation | Advisory lock `att_leave:<emp_id>` bersama | `1\|advisory:ExclusiveLock` (`waiting=1`) | `codes=0/0` (0 double-book) | **PASS** |
| **C8** Cross-company check-in (`PI-HQ` & `PI-SG`) | Disjoint advisory keys per karyawan/perusahaan | `none (disjoint)` (`waiting=0`) | `hq_sg_rows=2` (0 contention & 0 leak) | **PASS** |

*Seluruh baris uji sementara (`2027-06-15` s.d. `2027-06-17` & `CONC-C7-*`) dibersihkan tuntas di akhir eksekusi skrip.*
