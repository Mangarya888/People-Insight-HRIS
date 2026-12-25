# G15-B.2 — ETL & Data Processing Implementation Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Scope B (ETL Engine) & Scope E (Admin Operations)  
**Tanggal:** 20 Desember 2026  
**Migrasi Aditif:** [`0028_g15b2_analytics_etl_reporting_hardening.sql`](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0028_g15b2_analytics_etl_reporting_hardening.sql)  

---

## 1. Arsitektur ETL Tunggal (Tanpa Duplikasi Engine)

Sesuai prinsip arsitektur PeopleInsight, G15-B.2 **tidak membangun engine ETL kedua**. Pipeline yang sudah ada (`public.attendance_daily_facts` + `public.etl_runs` + `public.refresh_attendance_facts`) ditingkatkan secara aditif dan backward-compatible:

1. **Skema `public.etl_runs` (Aditif):**
   - `execution_mode text NOT NULL DEFAULT 'full' CHECK (execution_mode IN ('full', 'incremental', 'retry'))`
   - `duration_ms integer` (diukur presisi di PostgreSQL memakai `clock_timestamp()` minus `v_started_at`)
   - `retry_of_run_id uuid REFERENCES public.etl_runs(id) ON DELETE SET NULL`
   - `error_details text`
2. **Fungsi Inti `public.refresh_attendance_facts_v2(p_start_date, p_end_date, p_mode, p_retry_of_run_id)`:**
   - `SECURITY DEFINER`, `SET search_path = ''`, seluruh objek terkualifikasi `public.*`.
   - Otorisasi server-side wajib: `public.has_permission('attendance.manage', 'company', v_company_id)`.
   - Validasi rentang tanggal (maksimal 366 hari, `start <= end`, tidak boleh melebihi hari ini WITA).
   - **Mode `incremental`:** otomatis mendeteksi tanggal `max(work_date)` sukses atau perubahan terbaru pada `attendances`, `leave_requests`, `overtime_requests`, `employee_schedules`, `attendance_correction_requests` dan membatasi window pemrosesan ulang agar cepat.
   - **Mode `full`:** membangun ulang seluruh rentang tanggal secara atomik dan idempoten.
   - **Mode `retry`:** memvalidasi `p_retry_of_run_id` milik perusahaan yang sama dan berstatus `failed`, mewarisi `range_start`/`range_end` asli, lalu mencatat tautan `retry_of_run_id`.
   - **Optimasi Query (Single-Pass CTE):** mengganti correlated subquery `overtime_requests` (yang sebelumnya dieksekusi `loops=250` per pemanggilan) dengan CTE `ot_daily` + `lv_approved` yang di-`LEFT JOIN` satu kali (`loops=1`, pengurangan buffer hit `-99.2%`).
   - **Wrapper Backward-Compatible:** `public.refresh_attendance_facts(p_start_date date, p_end_date date)` tetap tersedia dengan signature identik dan mendelegasikan ke `refresh_attendance_facts_v2(..., 'full', NULL)`.
3. **Pencatatan Kegagalan Terstruktur:** `public.admin_record_etl_failure(...)` untuk pencatatan & audit kegagalan job per perusahaan (dengan otorisasi `attendance.manage`).

---

## 2. Konkurensi & Advisory Lock (PASS LIVE DATABASE)

Pengujian konkurensi nyata menggunakan 2 sesi PostgreSQL paralel (`scratch/run_g15b2_etl_concurrency.ps1`) terhadap PostgreSQL `17.12` lokal (`127.0.0.1:54322`):

- **Kunci Kanonik:** `pg_advisory_xact_lock(hashtextextended('etl:attendance_facts:' || v_company_id::text, 0))`
- **Baseline Pre/Post:** `PRE_BASELINE = 9|2|156|1` → `POST_BASELINE = 9|2|156|1` (`INTACT = True`, data sandbox dibersihkan sempurna).

| Skenario | Pengamatan `pg_locks` Nyata | Durasi | Integritas Data | Hasil |
| :--- | :--- | :--- | :--- | :--- |
| **`ETL-C1` — Concurrent Same-Company ETL** | Key `etl:attendance_facts:43f94686-facf-43f6-86d2-9019bb229e67`; `s1` memegang lock (`classid=4294967295`, `objid=2729349543`, `granted=t`, `matches_key=t`); `s2` menunggu `wait_event=advisory` (`granted=f`, `matches_key=t`). | `S1=1430ms`, `S2=1032ms` (terserialisasi) | `facts=5` (expected `5`), `runs=2` (expected `2`), **0 duplikat** | **PASS LIVE DATABASE** |
| **`ETL-C2` — Cross-Company Parallel ETL (`CoA` vs `CoB`)** | `CoA` memegang lock `etl:attendance_facts:<CoA>`; `CoB` tidak terblokir sama sekali karena kunci lock terisolasi per `company_id`. | `CoA=1394ms`, `CoB=103ms` (`< 800ms`) | `CoB_facts=5` (expected `5`), **0 cross-company lock contention** | **PASS LIVE DATABASE** |

---

## 3. Verifikasi Idempotensi, Failure Recovery & Admin Operations UI

- **Live SQL (`g15b2_analytics_etl_reporting_acceptance.sql`):**
  - Eksekusi `full` 2× berturut-turut menghasilkan jumlah baris fakta identik (`0` duplikat, `ON CONFLICT (employee_id, work_date) DO UPDATE`).
  - Eksekusi `incremental` menghasilkan `execution_mode = 'incremental'` dan `duration_ms >= 0`.
  - Pencatatan kegagalan + `retry` (`p_mode = 'retry'`, `p_retry_of_run_id`) berhasil merekonstruksi data dan menolak cross-company `retry_of_run_id` (`INVALID_RETRY_SOURCE`).
- **Live Authenticated (`run_g15b2_auth_security_e2e.mjs`):**
  - `P1` (`PI-HQ`): `full` (`157` baris, `18 ms`) & `incremental` (`78` baris, `2026-12-01..2026-12-21`) **PASS**.
  - `P7` (`PI-SG`): `full` (`71` baris, `6 ms`) **PASS**.
  - `P3` (Finance), `P4` (Dept Manager), `P5` (Employee HQ), `P8` (Employee SG): seluruhnya ditolak `FORBIDDEN` pada `refresh_attendance_facts` & `refresh_attendance_facts_v2`.
- **Browser E2E (`AdminDataPage.tsx`, Chrome `159.0.8154.112`):**
  - Tab `Pipeline ETL` menampilkan 4 kartu KPI (`Sinkronisasi sukses terakhir`, `Total riwayat job`, `Job gagal`, `Rata-rata durasi`), selector `Incremental Refresh` vs `Full Refresh`, modal konfirmasi wajib `Konfirmasi Full Refresh ETL` sebelum eksekusi full refresh, tombol `Detail` & `Retry` pada job berstatus gagal, dan tabel riwayat lengkap per perusahaan aktif.
  - Temuan inspeksi visual minor (duplikasi label `WITA WITA` pada kartu KPI ETL) telah diperbaiki langsung dan diverifikasi ulang melalui tangkapan layar `j2_etl_1440px.png`.
