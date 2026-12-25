# G15-B.2 — Data Accuracy & 9-Domain Reconciliation Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Scope F (Data Accuracy & Reconciliation)  
**Tanggal:** 20 Desember 2026  
**Sumber Bukti:** PostgreSQL `17.12` lokal (`127.0.0.1:54322`) — [`g15b2_analytics_etl_reporting_acceptance.sql`](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/tests/g15b2_analytics_etl_reporting_acceptance.sql) & Authenticated E2E (`run_g15b2_auth_security_e2e.mjs`)  

---

## 1. Matriks Rekonsiliasi 9 Domain Wajib

Setiap angka analitik, ETL, laporan, dan Group Dashboard telah direkonsiliasi secara eksak terhadap tabel sumber transaksi PostgreSQL (nol angka fabrikasi, nol pembulatan liar, nol silang perusahaan/mata uang):

| # | Domain Rekonsiliasi | Rumus / Tabel Sumber Kebenaran | Hasil Observasi Aktual (Live DB & Authenticated) | Deviasi | Status |
| :-: | :--- | :--- | :--- | :---: | :---: |
| **1** | **Headcount** | `COUNT(*) FROM public.employees WHERE company_id = <co> AND status = 'active'` vs `get_hr_analytics.kpis.active_headcount` & `employee_analytics.active_employees` & `get_group_dashboard_v2` | `PI-HQ`: `5` aktif (`3` ENG, `1` OPS, `1` FIN); `PI-SG`: `2` aktif (`2` ENG-SG); Grup: `7` aktif di `2` entitas. | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** |
| **2** | **Attendance & Absence Cutoff** | `SUM(attendance_daily_facts)` vs `get_hr_analytics` vs `get_workforce_analytics` (`summary.absences` vs `SUM(dept_summary.absent_days)`) | `PI-HQ` (`2026-11-01..2026-12-20`): `sum(dept.absent_days) = 72 === summary.absences = 72` (`DEF-G15B2-06` tertutup). `ETL facts` `PI-HQ` (`2026-11-01..2026-12-21`): `162` baris (`100%` cocok dengan `employees × active working dates`). | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** |
| **3** | **Leave (Working Days)** | `public.calc_leave_working_days(GREATEST(start_date, w_start), LEAST(end_date, w_end))` untuk `status = 'approved'` vs `get_group_dashboard_v2.leave_summary.approved_working_days` & `get_hr_analytics.leave_analytics` | Menggantikan `count(*)` (`DEF-G15B2-01`): hanya menghitung hari kerja aktual yang jatuh di dalam jendela tanggal; cuti multi-hari dihitung sesuai jumlah hari kerja teririsan, bukan `1` baris. | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** |
| **4** | **Overtime** | `SUM(approved_hours)` & `SUM(calculated_amount)` dari `public.overtime_requests WHERE status = 'approved'` vs `get_hr_analytics.overtime_analytics` & `get_hr_report('overtime_summary')` | `PI-HQ` (`2026-12-01..2026-12-21`): `1` pengajuan disetujui, **`2,5 jam`**, biaya tepat sesuai mata uang `IDR`. Pending/rejected tidak masuk total disetujui. | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** |
| **5** | **Finalized Payroll Only** | `SUM(gross)`, `SUM(net)`, `SUM(allowances)`, `SUM(deductions)` dari `public.payroll_records` berelasi `payroll_periods.status = 'finalized'` vs `get_hr_analytics.payroll_analytics` & `get_hr_report('payroll_final')` | `PI-HQ` (`2026-11` final): Gross **`Rp28.350.000`**, Tunjangan `Rp4.850.000`, Potongan `Rp100.000`, Net **`Rp28.250.000`** (`4` karyawan; draft dikecualikan). `PI-SG` (`2026-11` final): Gross **`SGD 12.600`**, Tunjangan `SGD 1.100`, Potongan `SGD 50`, Net **`SGD 12.550`** (`2` karyawan). | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** · **PASS BROWSER E2E** |
| **6** | **Group Dashboard Consolidation** | Agregasi lintas perusahaan terotorisasi pada `get_group_dashboard_v2` vs jumlah per perusahaan | `P0` Super Admin: `2` perusahaan (`PI-HQ` + `PI-SG`), `7` karyawan aktif, `payroll_by_currency` = `[{IDR: 28250000}, {SGD: 12550}]`. `P4` Dept Manager: `1` perusahaan, `3` karyawan aktif (`ENG` saja), `payroll = null` (`Terkunci`). | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** · **PASS BROWSER E2E** |
| **7** | **Date Filter Boundaries (WITA)** | Konversi batas hari `Asia/Makassar` (`UTC+8`) pada `get_hr_analytics`, `get_hr_report`, `refresh_attendance_facts_v2`, dan `get_group_dashboard_v2` | `get_hr_report('payroll_final', '2026-10-01', '2026-10-31', NULL)` mengembalikan **`0` baris** (`DEF-G15B2-04`); `refresh_attendance_facts_v2` menolak `end_date > today_wita` dan rentang `> 366` hari. | `0` | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** |
| **8** | **Company Isolation** | Pemisahan mutlak data `PI-HQ` (`00000000-0000-4000-8000-000000000010`) dan `PI-SG` | `P1` (`PI-HQ`) tidak pernah melihat baris `PI-SG` pada analitik, laporan, `etl_runs`, maupun `report_export_logs`; `P7` (`PI-SG`) melihat `0` baris `PI-HQ`; parameter tampering `p_department_id` lintas perusahaan ditolak `CROSS_COMPANY_FORBIDDEN`. | `0` kebocoran | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** · **PASS BROWSER E2E** |
| **9** | **IDR vs SGD Segregation** | Tidak ada penjumlahan lintas mata uang & tidak ada konversi kurs otomatis (FX) | `payroll_by_currency` mengelompokkan per `c.currency`; `AdminAnalyticsPage`, `AdminWorkforceAnalyticsPage`, `WorkforceKpiCards`, `OvertimeAnalytics`, `AdminGroupDashboardPage`, dan ekspor PDF/XLSX memformat `IDR` dan `SGD` secara independen. | `0` campuran | **PASS LIVE DATABASE** · **PASS AUTHENTICATED** · **PASS BROWSER E2E** |

---

## 2. Kesimpulan Rekonsiliasi

Seluruh **9/9 domain rekonsiliasi** lulus dengan **deviasi = 0** baik pada pengujian SQL langsung di PostgreSQL `17.12`, API terautentikasi JWT (`ANON_KEY`), maupun tampilan UI nyata di Chrome `159.0.8154.112`.
