# PeopleInsight Enterprise HRIS — G15.0 Phase C Controlled Concurrency Verification Report

> **Tanggal Eksekusi:** 20 Desember 2026  
> **Lingkungan Uji:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024` (`24/24`) · `psql 19.0`  
> **Status Akhir Phase C:** **`PASS (VERIFIED LIVE ON POSTGRESQL 17.12)`** — Kunci advisory kanonik `payroll:<company_id>:<month_start>` terverifikasi identik 100% melalui `(classid, objid)` pada `pg_locks` dengan dua aktor terautentikasi berbeda; sandbox dibersihkan secara bedah tanpa `db reset` dan baseline `PI-HQ` tetap utuh 100%.  
> **Produksi / `.env.local` / Migrasi Baru / `db reset`:** Nol sentuhan · **Anggaran:** Rp0.

---

## 1. Tujuan & Desain Eksperimen Terkontrol

Membuktikan secara langsung pada skema **pasca-migrasi `0024`** bahwa dua transaksi paralel dari **dua aktor berbeda** pada perusahaan dan bulan yang sama memperoleh dan saling menunggu pada **advisory lock kanonik yang persis sama** (`payroll:<company_id>:<month_start>`):

- **Sesi 1 (`g15c_s1_finance_finalize`):** Aktor **Finance Approver** (`finance_approver`, `profile_id = 76e13c87-fac5-49d1-88e4-c84a10509aad`) menjalankan `public.finalize_payroll(p_period_id)` pada periode draft `2026-09-01`, lalu menahan transaksi selama `1,5` detik (`pg_sleep(1.5)`) sebelum `COMMIT`.
- **Sesi 2 (`g15c_s2_hr_correction`):** Aktor **HR Manager** (`hr_manager`, `profile_id = 41315e92-2296-47c0-b3ae-424c3d977257`), dimulai `200 ms` sesudah Sesi 1, menjalankan `public.review_attendance_correction(p_corr_id, 'approved', ...)` pada koreksi absensi karyawan perusahaan yang sama bertanggal `2026-09-10`.
- **Sesi Observer:** Dijalankan `500 ms` sesudah Sesi 2 untuk mengambil snapshot kernel `pg_locks` JOIN `pg_stat_activity` dan memverifikasi kecocokan 64-bit `(classid, objid)` terhadap `hashtext('payroll:<company_id>:2026-09-01')::bigint`.

---

## 2. Bukti PostgreSQL Live — Identitas Kunci Kanonik & `pg_locks`

### A. Parameter & Perhitungan Hash Kanonik (Live)

| Atribut | Nilai Aktual Terverifikasi Live |
|---|---|
| **Sandbox Company (`CA-G15C`)** | `251acb6e-6986-489c-890a-da430ef75d73` |
| **`month_start`** | `2026-09-01` |
| **Kunci Kanonik (`text`)** | `payroll:251acb6e-6986-489c-890a-da430ef75d73:2026-09-01` |
| **Calculated `hashtext(key)::bigint`** | **`1972909554`** |
| **Expected `(classid, objid)` (64-bit split)** | **`classid = 0`**, **`objid = 1972909554`** |
| **Finance Approver (`S1`) `profile_id`** | `76e13c87-fac5-49d1-88e4-c84a10509aad` |
| **HR Manager (`S2`) `profile_id`** | `41315e92-2296-47c0-b3ae-424c3d977257` |
| **Draft Payroll Period (`2026-09-01`)** | `a1f46dd0-0b0b-49ed-ad70-e5f771dc47d6` |
| **Pending Attendance Correction (`2026-09-10`)** | `183e011b-1396-4ca4-b627-9efc75798eed` |

### B. Snapshot Aktual `pg_locks` Saat Kontensi Berlangsung (Live)

```text
              company_id              | month_start | calc_hash  | expected_classid | expected_objid |     application_name     | locktype | observed_classid | observed_objid |     mode      | granted | wait_event_type | wait_event | matches_canonical_payroll_key
--------------------------------------+-------------+------------+------------------+----------------+--------------------------+----------+------------------+----------------+---------------+---------+-----------------+------------+-------------------------------
 251acb6e-6986-489c-890a-da430ef75d73 | 2026-09-01  | 1972909554 |                0 |     1972909554 | g15c_s1_finance_finalize | advisory |                0 |     1972909554 | ExclusiveLock | t       | Timeout         | PgSleep    | t
 251acb6e-6986-489c-890a-da430ef75d73 | 2026-09-01  | 1972909554 |                0 |     1972909554 | g15c_s2_hr_correction    | advisory |                0 |     1623004410 | ExclusiveLock | t       | Lock            | advisory   | f
 251acb6e-6986-489c-890a-da430ef75d73 | 2026-09-01  | 1972909554 |                0 |     1972909554 | g15c_s2_hr_correction    | advisory |                0 |     1972909554 | ExclusiveLock | f       | Lock            | advisory   | t
(3 rows)
```

### C. Hasil Akhir Dua Sesi & Integritas Data Pasca-Balapan (Live)

| Sesi | Exit Code | Durasi | Output Aktual PostgreSQL | Status |
|---|---:|---:|---|---|
| **`S1_Finance_Finalize`** | `0` | `1624 ms` | `status = finalized` → `COMMIT` | **PASS** |
| **`S2_HR_Correction`** | `3` | `1302 ms` | `ERROR: PERIOD_FINALIZED` (`review_attendance_correction` baris 68) → rollback otomatis | **PASS** |

State database sesaat setelah kedua sesi selesai (sebelum pembersihan sandbox):
- `payroll_periods.status` = **`finalized`**
- `payroll_periods.finalized_by` = **`76e13c87-fac5-49d1-88e4-c84a10509aad`** (`FinA`)
- `attendance_correction_requests.status` = **`pending`** (tetap tidak berubah)
- `attendance_correction_logs` = **`0` baris** (tidak ada log parsial/ganda)
- `attendances` (`2026-09-10`) = **`0` baris** (tidak ada mutasi absensi pasca-finalisasi payroll)

### D. Penutupan Analisis Forensik `matches_canonical_payroll_key = f` Sebelumnya
Pengujian ini juga mengonfirmasi secara empiris dua penyebab *false negative* pada skrip observer sebelumnya (`task-2701.log`):
1. Interpolasi PowerShell `$coId:2026-09-01` (tanpa kurung kurawal `${coId}:2026-09-01`) diinterpretasikan PowerShell sebagai variabel berscope `$coId:2026` (string kosong → menghasilkan `'payroll:-09-01'`).
2. Perbandingan langsung `l.objid = hashtext(...)` antara `oid` tak bertanda dan `int4` bertanda gagal ketika `hashtext()` negatif.
Dengan memperbaiki keduanya (`${coId}` + perbandingan 64-bit `(classid, objid)`), kedua baris kontensi (`S1 granted = t` dan `S2 granted = f`) terbukti langsung **`matches_canonical_payroll_key = t`**.

---

## 3. Verifikasi Pembersihan Bedah Sandbox & Keutuhan Baseline `PI-HQ` (Tanpa `db reset`)

Seluruh baris sandbox dihapus secara terarah berdasarkan UUID sandbox (`coId`, `grpId`, `finUid`, `hrUid`, `empUid`) dalam satu transaksi `BEGIN ... COMMIT` (urutan FK terbalik) tanpa menyentuh `PI-HQ`, `PI-GROUP`, `ENG`/`FIN`/`OPS`, `PI-001`–`PI-004`, atau `leave_types` `PI-HQ`:

| Snapshot (Urutan Kolom: `auth_users\|profiles\|groups\|companies\|depts\|emps\|leave_types\|periods\|records\|corr_reqs\|corr_logs\|attendances\|rbac_logs`) | Nilai Aktual Live |
|---|---|
| **Pre-Phase C Baseline** | `0\|0\|1\|1\|3\|4\|3\|0\|0\|0\|0\|0\|0` |
| **Post-Cleanup Baseline** | `0\|0\|1\|1\|3\|4\|3\|0\|0\|0\|0\|0\|0` |
| **Hasil Perbandingan** | **`BASELINE_EXACT_MATCH=TRUE`** (`0` residu sandbox, `PI-HQ` 100% utuh) |

---

## 4. Pemisahan Jenis Bukti

- **Bukti PostgreSQL Live:** 100% bagian 2 & 3 di atas dijalankan langsung pada PostgreSQL `17.12` (`127.0.0.1:54322`) melalui dua sesi `psql 19.0` terpisah + sesi observer.
- **Mocked Frontend Tests:** Tidak digunakan pada laporan ini (`N/A`).
- **Pemeriksaan Statis:** Hanya untuk memverifikasi ketiadaan perubahan migrasi `0001`–`0024` dan ketiadaan `supabase/.temp/project-ref`.

**Kesimpulan Phase C:** **`PASS`**. Gerbang syarat masuk ke **G15.1 Local E2E Provisioning** terpenuhi.
