# G15-B.2 — PostgreSQL Query Performance & Indexing Benchmark Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Scope G (Performance & DB Optimization)  
**Tanggal:** 20 Desember 2026  
**Engine:** PostgreSQL `17.12` lokal (`127.0.0.1:54322`, Docker `desktop-linux`)  
**Metode:** Pengukuran nyata `EXPLAIN (ANALYZE, BUFFERS)` **SEBELUM** (`0027`) dan **SESUDAH** (`0028`) pada dataset lokal yang sama.

---

## 1. Enam Indeks Komposit Berbasis Bukti (Ditambahkan pada Migrasi `0028`)

| # | Nama Indeks | Tabel & Kolom | Tujuan Optimasi |
| :-: | :--- | :--- | :--- |
| 1 | `idx_facts_company_date_dept` | `public.attendance_daily_facts (company_id, work_date, department_id)` | Mempercepat scan fakta ETL per perusahaan, rentang tanggal, dan filter departemen pada `get_hr_analytics`, `get_group_dashboard_v2`, & `attendance_summary`. |
| 2 | `idx_attendances_company_date` | `public.attendances (company_id, work_date, employee_id)` | Mempercepat `attendance_daily`, perhitungan `early_leave`, dan freshness check ETL. |
| 3 | `idx_leave_requests_company_status_dates` | `public.leave_requests (company_id, status, start_date, end_date)` | Mempercepat deteksi irisan tanggal cuti disetujui pada ETL, `get_hr_analytics`, dan `get_group_dashboard_v2`. |
| 4 | `idx_overtime_requests_company_status_date` | `public.overtime_requests (company_id, status, work_date, employee_id)` | Mengeliminasi full-scan saat membangun CTE `ot_daily` dan analitik lembur. |
| 5 | `idx_payroll_records_company_period_dept` | `public.payroll_records (company_id, period_id, department_name_snapshot)` | Mempercepat agregasi payroll final per departemen dan laporan `payroll_final`/`payroll_by_department`. |
| 6 | `idx_etl_runs_company_started` | `public.etl_runs (company_id, started_at DESC)` | Mempercepat monitoring riwayat 30 job terakhir dan penentuan watermark incremental ETL. |

---

## 2. Hasil Benchmark Nyata `EXPLAIN (ANALYZE, BUFFERS)` — BEFORE vs AFTER (`PERFORMANCE BENCHMARK`)

| Target Query / RPC | BEFORE (`0027`) | AFTER (`0028`) | Peningkatan Aktual |
| :--- | :--- | :--- | :--- |
| **1. ETL Overtime Aggregation (`refresh_attendance_facts`)** | Correlated `SubPlan 1` **`loops=250`**, `shared hit=251`, execution **`1.110 ms`**, cost `5486.11` | Single-pass `Hash Left Join` CTE `ot_daily`: **`loops=1`**, `shared hit=2`, execution **`0.366 ms`**, cost `87.91` | **3.0× lebih cepat**, **`-99.6%` loops**, **`-99.2%` shared buffer hits** |
| **2. `get_workforce_analytics('2026-11-01', '2026-12-20', NULL)`** | 3× redundant `generate_series` scans; **`41.496 ms`**, `shared hit=2,145`, `read=22` | Konsolidasi 1 `MATERIALIZED` CTE pass + index; **`18.676 ms`**, `shared hit=398`, `read=0` | **-55.0% latency (`2.22×` lebih cepat)**, **`-81.4%` buffer hits**, **`0` disk reads** |
| **3. `get_hr_analytics('2026-11-01', '2026-12-20', NULL)`** | **`53.774 ms`** (hanya metrik dasar G5) | **`41.933 ms`** (sekaligus menghitung seluruh **6 domain Scope A**!) | **-22.0% latency** sambil menyajikan 6× keluasan metrik |
| **4. `get_group_dashboard` → `get_group_dashboard_v2`** | **`16.514 ms`**, `shared hit=453` (tanpa tren bulanan & perbandingan departemen) | **`13.537 ms`**, `shared hit=183` (dengan tren bulanan, perbandingan departemen, & filter organisasi penuh) | **-18.0% latency**, **`-59.6%` buffer hits** |

---

## 3. Pengamatan Durasi Runtime ETL (Live Authenticated)

- `PI-HQ` Full Refresh (`2026-11-01..2026-12-21`, `157–162` baris fakta): **`9–19 ms`** (rata-rata **`13 ms`** di PostgreSQL).
- `PI-HQ` Incremental Refresh (`2026-12-01..2026-12-21`, `78` baris fakta): **`9 ms`**.
- `PI-SG` Full Refresh (`71` baris fakta): **`6 ms`**.

Seluruh query analitik, ETL, laporan, dan dashboard konsolidasi beroperasi di bawah **`< 45 ms`** pada PostgreSQL lokal tanpa memerlukan server tambahan, Redis, ataupun worker berbayar (anggaran tetap **Rp0**).
