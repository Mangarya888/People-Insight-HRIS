# PeopleInsight Enterprise HRIS — G15-B.1 Payroll Concurrency & Lock Verification Report

> **Tanggal Eksekusi:** 20 Desember 2026 (`Asia/Makassar` / WITA)  
> **Lingkungan:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0027` (`27/27`)  
> **Klasifikasi Bukti:** **`PASS LIVE DATABASE`** (8/8 skenario multi-sesi paralel `psql` independen dengan inspeksi kernel `pg_locks` & `pg_stat_activity`)  
> **Integritas Baseline:** `PRE_BASELINE === POST_BASELINE` (`9|2|2|4|7|7|1|4|4|6|0|0`) — `BASELINE_INTACT = True`, nol data non-sandbox diubah atau dihapus.

---

## 1. Arsitektur Penguncian Kanonik (`0027`)

Untuk mengeliminasi deadlock AB-BA (`SQLSTATE 40P01`) dan race condition antara payroll, komponen gaji, lembur, koreksi absensi, dan Enterprise Approval Engine, Migrasi `0027` menegakkan hierarki lock deterministik:

1. **Level 1 (Engine Approval — opsional):** `pg_advisory_xact_lock(hashtext('approval_submit:' || mod || ':' || entity_id))` atau `pg_advisory_xact_lock(hashtext('approval_instance:' || instance_id))`
2. **Level 2 (Attendance/Leave — opsional):** `pg_advisory_xact_lock(hashtext('att_leave:' || employee_id))`
3. **Level 3 (Kunci Kanonik Payroll per Perusahaan & Bulan):** `pg_advisory_xact_lock(hashtext('payroll:' || company_id::text || ':' || period_start::text))` — di `admin_set_salary_component`, seluruh periode `>= p_effective_from` dikunci berurutan naik (`ORDER BY period_start ASC`).
4. **Level 4 (Row Locks):** `payroll_periods FOR UPDATE` → `payroll_records FOR UPDATE ORDER BY employee_id ASC`.

---

## 2. Ringkasan Hasil 8 Skenario Konkurensi Multi-Sesi (`8/8 PASS`, `0` Deadlock)

Skrip eksekusi: `scratch/run_g15b1_concurrency_8.ps1` terhadap sandbox 2 perusahaan sintetis terisolasi (`CO-B1A` `company_id = 8c8ac80e-8ffd-412f-ae45-dec24fddf7d1`, `CO-B1B` `SGD`), seluruh sesi berjalan sebagai `SET LOCAL ROLE authenticated` dengan klaim JWT masing-masing aktor.

| # | Skenario | Aktor Paralel (S1 vs S2) | Kunci Kanonik & Bukti `pg_locks` `(classid, objid)` | Durasi (S1 / S2) | Hasil S1 & S2 | Status |
|---|---|---|---|---|---|---|
| **SC1** | Concurrent `generate_payroll` (bulan sama `2026-08-01`) | `HR1` vs `HR2` (`CO-B1A`) | `payroll:8c8ac80e-...:2026-08-01` → `(4294967295, 3468198242)` · S1 `granted=t`, S2 `granted=f`, **`matches_canonical_key=t`** | `1636ms` / `953ms` | S1 & S2 selesai serial; pasca-commit tepat **`1` periode & `5` record** (`0` duplikasi) | **`PASS LIVE DATABASE`** |
| **SC2** | Concurrent `finalize_payroll` (`2026-10-01`) | `Fin1` vs `Fin2` (`CO-B1A`) | `payroll:8c8ac80e-...:2026-10-01` → `(0, 653494552)` · S1 `granted=t`, S2 `granted=f`, **`matches_canonical_key=t`** | `1614ms` / `1131ms` | S1 → `finalized`; S2 menunggu lock → **`ERROR: PERIOD_FINALIZED`** | **`PASS LIVE DATABASE`** |
| **SC3** | `finalize_payroll` (`2026-09-01`) vs `admin_set_salary_component` (`effective_from = 2026-01-01`) | `Fin1` vs `HR1` (`CO-B1A`) | `payroll:8c8ac80e-...:2026-09-01` → `(0, 183728417)` · S2 mengunci periode naik (`05`–`08`) lalu terblokir pada `(0, 183728417)` `granted=f`, **`matches_canonical_key=t`** | `1604ms` / `1050ms` | S1 → `finalized` (`base_salary` tetap `4000000`); S2 → **`ERROR: PERIOD_FINALIZED`** | **`PASS LIVE DATABASE`** |
| **SC4** | `finalize_payroll` vs `review_overtime_request` (`2026-08-01`) | `Fin1` vs `HR1` (`CO-B1A`) | `payroll:8c8ac80e-...:2026-08-01` → `(4294967295, 3468198242)` · S2 terblokir `granted=f`, **`matches_canonical_key=t`** | `1653ms` / `1084ms` | S1 → `finalized`; S2 → **`ERROR: PERIOD_FINALIZED`**; status lembur tetap `pending` | **`PASS LIVE DATABASE`** |
| **SC5** | `finalize_payroll` vs `review_attendance_correction` (`2026-07-01`) | `Fin1` (Finance Approver) vs `HR1` (HR Manager) | `payroll:8c8ac80e-...:2026-07-01` → `(0, 988857448)` · S2 terblokir `granted=f`, **`matches_canonical_key=t`** | `1624ms` / `1056ms` | S1 → `finalized`; S2 → **`ERROR: PERIOD_FINALIZED`**; status koreksi tetap `pending` | **`PASS LIVE DATABASE`** |
| **SC6** | Concurrent Idempotent Retry (`submit_approval_instance` & `process_approval_action` pada `2026-06-01`) | `HR1` vs `HR2` (6A); `Fin1` vs `Fin1` (6B) + `FinB` cross-tenant probe | `payroll:8c8ac80e-...:2026-06-01` → `(4294967295, 2390237716)` + `approval_submit` `(0, 1004264401)` · S2 serialisasi lalu lulus double-check idempotensi (`DEF-G15B1-08`) | 6A: `1228ms`/`750ms`; 6B: `1250ms`/`623ms` | Tepat **`1` instance** (`98c93eca-...`), **`1` keputusan `approved`**, payroll **`finalized`**; retry konflik (`rejected`) → **`IDEMPOTENCY_CONFLICT`**; probe `FinB` → **`CROSS_COMPANY_FORBIDDEN`** | **`PASS LIVE DATABASE`** |
| **SC7** | Percobaan Mutasi Payroll Final & Rollback `paid -> unpaid` (`2026-07-01`) | `HR1`, `Fin1`, & Direct SQL Trigger | Trigger `trg_payroll_periods_immutable_final` & `trg_payroll_records_immutable_final` (`0027`) | N/A (sinkron) | `update_payroll_draft` → `PERIOD_FINALIZED`; `generate_payroll` → `PERIOD_FINALIZED`; Direct `UPDATE periods/records` → `PERIOD_FINALIZED`; `mark_payroll_paid` → `paid`; Direct `paid -> unpaid` → **`INVALID_STATUS`** | **`PASS LIVE DATABASE`** |
| **SC8** | Cross-Company Concurrent Finalization (`2026-05-01` `CO-B1A` vs `CO-B1B`) + Serangan Lintas Perusahaan | `Fin1` (`CO-B1A`) vs `AdminB` (`CO-B1B`) | `CO-B1A` `(0, 1221308459)` vs `CO-B1B` `(0, 1294588843)` — kunci berbeda, **nol saling blokir** | `1846ms` / **`187ms`** (`<800ms`) | Kedua perusahaan selesai `finalized` paralel tanpa menunggu; serangan `Fin1` ke `CO-B1B` → **`ERROR: FORBIDDEN`** | **`PASS LIVE DATABASE`** |

---

## 3. Temuan Defect Konkurensi Nyata yang Tertangkap & Ditutup (`DEF-G15B1-08`)

Pada eksekusi pertama **SC6** (`task-3464`), pengujian konkurensi 2-sesi membongkar cacat race condition nyata pada `process_approval_action` (warisan `0015`/`0017`):
- **Gejala:** Ketika S1 dan S2 memanggil `process_approval_action(inst, 'approved', ..., p_idempotency_key)` secara bersamaan, S2 melewatkan pemeriksaan `idempotency_key` pra-lock, menunggu advisory lock sampai S1 commit + auto-finalize, lalu gagal dengan `ERROR: PERIOD_FINALIZED` alih-alih mengembalikan instance `approved` secara idempoten.
- **Perbaikan (`0027`):** Menambahkan pemeriksaan ulang `idempotency_key` pasca-lock (*double-checked locking*) serta verifikasi `public.can_access_company()` pada baik `process_approval_action` maupun `submit_approval_instance`.
- **Verifikasi Ulang (`task-3486`):** SC6A & SC6B lulus **100%** (kedua sesi mengembalikan hasil idempoten tanpa error, `1` instance, `1` keputusan, `IDEMPOTENCY_CONFLICT` untuk aksi berbeda, dan `CROSS_COMPANY_FORBIDDEN` untuk aktor lintas perusahaan).

---

## 4. Kesimpulan Konkurensi

- **Deadlock (`SQLSTATE 40P01`):** **`0`**
- **Duplicate Payroll Period / Record / Approval Decision:** **`0`**
- **Partial Commit / Snapshot Corruption:** **`0`**
- **Cross-Company Lock Contention:** **`0`** (`CO-B1B` selesai dalam `187ms` saat `CO-B1A` menahan lock `1846ms`)
- **Status:** **`PASS LIVE DATABASE` (`8/8`)**.
