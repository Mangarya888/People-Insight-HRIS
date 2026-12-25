# G9.3 — Two-Session PostgreSQL Concurrency Test Report

> **Pembaruan Terakhir:** 20 Desember 2026 (G15 Preparation — Rekonsiliasi Bukti Kunci Advisory Payroll Kanonik G9.3F vs G9.3H Package B)  
> **Lingkungan Uji:** PostgreSQL `17.12.0.009` Lokal (`127.0.0.1:54322`) · 2 Sesi `psql 19.0` Independen Paralel · **Produksi:** Tidak tersentuh  
> **Status Ringkas:**  
> - **Baseline G9.3F (`0001`–`0023`):** **`5/5 PASS LIVE`** + pencocokan hash kunci advisory kanonik **`VERIFIED DIRECTLY (t)`**.  
> - **Regresi G9.3H Package B (`0001`–`0024`):** **`5/5 PASS LIVE`** (kontensi & `ERROR: PERIOD_FINALIZED` teramati), **NAMUN pencocokan hash kunci advisory kanonik pasca-`0024` ditandai `REQUIRES CONTROLLED LOCAL RERUN`** (alasan teknis dan rencana rerun tercatat rinci di Bagian 3).

---

## 1. Hasil Aktual 5 Skenario Konkurensi 2 Sesi Paralel

| # | Skenario Konkurensi | Aktor Paralel (`authenticated`) | G9.3F (`0023`) | G9.3H Package B (`0024`, `task-2701.log`) | State Akhir DB & Invarian |
|---|---|---|---|---|---|
| **1A** | Parallel Payroll Generation (Co A vs Co B — Independen) | `AdmA` (Co A) vs `AdmB` (Co B) pada `2026-10-01` | `PASS` (`S1 1117ms`, `S2 124ms`, `2\|2`) | `PASS` *(terverifikasi tidak terblokir lintas perusahaan)* | 2 periode pada 2 perusahaan berbeda, 0 saling blokir. |
| **1B** | Parallel Payroll Generation (Perusahaan Sama Co A) | `AdmA` vs `HrA` pada `2026-08-01` | `PASS` (`S1 1127ms`, `S2 816ms`, `1\|5`) | `PASS` (`S2 exit=0, 799ms`, `1\|5`) | 1 periode, 5 record, 0 duplikasi. |
| **2** | Duplicate Leave Accrual | `AdmA` vs `HrA` pada `2026-06-01` | `PASS` (`S1 created:1`, `S2 skipped:1`, `1` baris) | `PASS` (`S1 1205ms created:1`, `S2 885ms skipped:1`, `1` baris) | 1 baris `periodic_accrual`, 0 duplikasi. |
| **3** | Parallel Approval Decisions (`process_approval_action`) | `MgrA` (2 sesi paralel beda idempotency key + retry) | `PASS` (`S1 pending`, `S2 FORBIDDEN`, `1` approved) | `PASS` (`S1 1212ms pending`, `S2 948ms FORBIDDEN`, retry `2\|pending`, `1` approved) | 1 keputusan `approved` di `approval_step_decisions`. |
| **4** | Carry-Forward Retries (`2026 → 2027`) | `AdmA` vs `HrA` pada tipe cuti Co A | `PASS` (`S1 transferred:1`, `S2 skipped:1`) | `PASS` (`S1 1363ms transferred:1`, `S2 804ms skipped:1`) | `carry_forward_out=-1.00 (1)` & `carry_forward=+1.00 (1)`. |
| **5** | Attendance Correction vs Payroll Finalization (**2 Aktor Berbeda + `pg_locks`**) | **`FinA` (Finance Approver)** `finalize_payroll` vs **`HrA` (HR Manager)** `review_attendance_correction` pada `2026-09` | **`PASS` + Canonical Key Match `VERIFIED (t)`** (`S1 1632ms finalized`, `S2 1272ms PERIOD_FINALIZED`) | **`PASS (Contention Observed)` — Canonical Key Match `REQUIRES CONTROLLED LOCAL RERUN`** (`S1 1887ms finalized`, `S2 1800ms PERIOD_FINALIZED`) | `finalized \| pending \| 0` baris absensi; payroll final imutabel, 0 deadlock. |

---

## 2. Bukti Langsung Kernel PostgreSQL `pg_locks` — Run G9.3F (`0001`–`0023`) [DIRECTLY VERIFIED]

Rekaman aktual yang terverifikasi secara langsung pada run G9.3F (migrasi `0001`–`0023`):

| Atribut Bukti | Nilai Terverifikasi Langsung |
|---|---|
| **`company_id`** | `57cdd1b1-1112-408e-8192-d3e7cbe7e17f` |
| **`month_start`** | `2026-09-01` |
| **Kunci Kanonik (`text`)** | `payroll:57cdd1b1-1112-408e-8192-d3e7cbe7e17f:2026-09-01` |
| **Calculated `hashtext(key)` (`int4` / `bigint`)** | `1563043282` (`0x5D2A1952`, positif → upper 32-bit `0`, lower 32-bit `1563043282`) |
| **Observed `pg_locks` (`classid`, `objid`)** | `classid = 0`, `objid = 1563043282` |
| **Status Kecocokan Kunci Kanonik** | **`VERIFIED DIRECTLY (t)`** (`hashtext(...) = 1563043282`) |

```text
     application_name     | locktype | classid |   objid    |     mode      | granted | wait_event_type | wait_event
--------------------------+----------+---------+------------+---------------+---------+-----------------+------------
 g93f_s1_finance_finalize | advisory |       0 | 1563043282 | ExclusiveLock | t       | Timeout         | PgSleep
 g93f_s2_hr_correction    | advisory |       0 | 1394583250 | ExclusiveLock | t       | Lock            | advisory
 g93f_s2_hr_correction    | advisory |       0 | 1563043282 | ExclusiveLock | f       | Lock            | advisory
```

- `g93f_s2_hr_correction` lebih dulu memperoleh `att_leave:<emp_id>` (`objid = 1394583250`, `granted = t`), lalu menunggu `payroll:57cdd1b1-1112-408e-8192-d3e7cbe7e17f:2026-09-01` (`objid = 1563043282`, `granted = f`, `wait_event = advisory`) yang dipegang `g93f_s1_finance_finalize`.
- Urutan kunci asiklik (`att_leave:<emp_id>` → `payroll:<company_id>:<month_start>`) mencegah deadlock secara deterministik.

---

## 3. Rekonsiliasi Bukti Run G9.3H Package B (`0001`–`0024`) [CANONICAL MATCH: REQUIRES CONTROLLED LOCAL RERUN]

Rekaman aktual yang teramati pada `task-2701.log` setelah migrasi `0024` diterapkan:

```text
     application_name     | locktype |  classid   |   objid    |     mode      | granted | wait_event_type | wait_event | matches_canonical_payroll_key
--------------------------+----------+------------+------------+---------------+---------+-----------------+------------+-------------------------------
 g93f_s1_finance_finalize | advisory | 4294967295 | 3746441458 | ExclusiveLock | t       | Timeout         | PgSleep    | f
 g93f_s2_hr_correction    | advisory | 4294967295 | 3115532583 | ExclusiveLock | t       | Lock            | advisory   | f
 g93f_s2_hr_correction    | advisory | 4294967295 | 3746441458 | ExclusiveLock | f       | Lock            | advisory   | f
```

| Atribut Bukti | Nilai Aktual pada `task-2701.log` |
|---|---|
| **`company_id`** | **Tidak terekam** *(baris awal output harness terpotong oleh `Select-Object -Last 40` dan sandbox di-reset bersih setelah pengujian)* |
| **`month_start`** | `2026-09-01` |
| **Observed `pg_locks` (`classid`, `objid`)** | `classid = 4294967295` (`0xFFFFFFFF`), `objid = 3746441458` (`0xDF4E3872`) |
| **Nilai Signed 64-bit / 32-bit dari `(classid, objid)`** | `-548525838` (`(4294967295::bigint << 32) \| 3746441458::bigint`) |
| **Calculated `hashtext('payroll:<company_id>:2026-09-01')`** | **Tidak dapat dihitung ulang secara langsung** karena `company_id` sandbox tidak terekam di log yang tersisa |
| **Kolom `matches_canonical_payroll_key` pada Log** | **`f` (FALSE)** |
| **Status Kecocokan Kunci Kanonik Pasca-`0024`** | **`REQUIRES CONTROLLED LOCAL RERUN`** *(tidak diklaim cocok tanpa verifikasi langsung)* |

### Analisis Akar Masalah Teknis Mengapa `matches_canonical_payroll_key` Bernilai `f`
1. **Bug Perbandingan Tipe Signed `int4` vs Unsigned `oid` pada Query Observer Harness (Bukan Cacat SQL `0023`/`0024`):**
   - Di `run_concurrency_5.ps1` baris 358, observer menjalankan ekspresi `(l.objid = hashtext('payroll:$coA:2026-09-01'))`.
   - `hashtext(text)` mengembalikan **`integer` bertanda 32-bit (`int4`)** pada rentang `[-2147483648, +2147483647]`.
   - Saat nilai `hashtext()` **negatif** (~50% probabilitas untuk UUID acak, mis. `-548525838`), `pg_advisory_xact_lock(bigint)` melakukan *sign-extension* ke 64-bit (`0xFFFFFFFF_DF4E3872`), sehingga PostgreSQL menyimpan `classid = 4294967295` (`0xFFFFFFFF`, tipe `oid`) dan `objid = 3746441458` (`0xDF4E3872`, tipe `oid` tak bertanda).
   - Ketika PostgreSQL mengevaluasi `l.objid = hashtext(...)`, kedua sisi di-cast ke `bigint`: `3746441458::bigint = (-548525838)::bigint`, yang **selalu menghasilkan `false` (`f`)** meskipun kunci advisory yang dipegang `S1` dan ditunggu `S2` adalah kunci kanonik yang sama persis.
2. **Catatan Integritas Kode vs Bukti:**
   - Migrasi `0024` tidak mengubah satu pun fungsi payroll/advisory lock dari `0023` (`finalize_payroll`, `generate_payroll`, `review_attendance_correction`, `review_overtime_request`, `review_leave_request`, `admin_set_salary_component`).
   - Meskipun demikian, sesuai kebijakan bukti ketat (tidak melaporkan *canonical key match* tanpa verifikasi langsung), pembuktian pencocokan hash kunci kanonik pasca-`0024` **tetap ditandai `REQUIRES CONTROLLED LOCAL RERUN`**.

### Query Observer Terkoreksi untuk Controlled Local Rerun (Saat Pemilik Mengizinkan Start Docker/Supabase di G15)
Pada eksekusi ulang lokal terkontrol nanti, harness wajib mencetak lengkap `company_id`, `month_start`, `calculated_hash`, `expected_classid`, `expected_objid`, `observed_classid`, `observed_objid`, dan perbandingan 64-bit bertanda yang tepat:

```sql
WITH expected AS (
  SELECT
    '<actual_company_id>'::uuid AS company_id,
    '2026-09-01'::date AS month_start,
    hashtext('payroll:' || '<actual_company_id>' || ':2026-09-01')::bigint AS calc_hash
)
SELECT
  e.company_id,
  e.month_start,
  e.calc_hash,
  ((e.calc_hash >> 32) & x'ffffffff'::bigint)::oid AS expected_classid,
  (e.calc_hash & x'ffffffff'::bigint)::oid AS expected_objid,
  a.application_name,
  l.classid AS observed_classid,
  l.objid AS observed_objid,
  l.granted,
  a.wait_event_type,
  a.wait_event,
  (
    l.classid = ((e.calc_hash >> 32) & x'ffffffff'::bigint)::oid
    AND l.objid = (e.calc_hash & x'ffffffff'::bigint)::oid
  ) AS matches_canonical_payroll_key
FROM pg_locks l
JOIN pg_stat_activity a ON a.pid = l.pid
CROSS JOIN expected e
WHERE l.locktype = 'advisory'
  AND a.application_name IN ('g93f_s1_finance_finalize', 'g93f_s2_hr_correction')
ORDER BY a.application_name, l.granted DESC, l.objid;
```

---
## Pembaruan G15.0 Phase C — Controlled Local Rerun (2026-12-20) — **VERIFIED DIRECTLY (	) PASCA- 024**
- **Company ID Sandbox (CA-G15C):** `251acb6e-6986-489c-890a-da430ef75d73` · **Month:** `2026-09-01`
- **Canonical Key:** `payroll:251acb6e-6986-489c-890a-da430ef75d73:2026-09-01` · **Calculated Hash:** `1972909554` (`classid=0`, `objid=1972909554`)
- **Observed pg_locks:** `S1` (Finance Approver) `granted=t`, `S2` (HR Manager) `granted=f` (wait_event=advisory) pada `(classid=0, objid=1972909554)` → **matches_canonical_payroll_key = t** untuk kedua sesi!
- **Outcome:** `S1 finalized (1624ms)`, `S2 ERROR: PERIOD_FINALIZED (1302ms)`, `corr_status=pending`, `att_rows=0`; pembersihan bedah sandbox lulus (PRE_BASELINE = POST_BASELINE).
- **Laporan Lengkap:** [G15_0_PHASE_C_CONCURRENCY_REPORT.md](G15_0_PHASE_C_CONCURRENCY_REPORT.md).
