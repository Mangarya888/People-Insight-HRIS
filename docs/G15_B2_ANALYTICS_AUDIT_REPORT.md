# G15-B.2 — Enterprise Analytics Audit Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Enterprise Analytics, ETL, Reporting & Admin Operations E2E  
**Tanggal:** 20 Desember 2026  
**Target Lingkungan:** Localhost only (`127.0.0.1:54321` / `127.0.0.1:54322`, PostgreSQL `17.12`, Docker `desktop-linux`, `linked_project = null`)  
**Anggaran Infrastruktur:** Rp0  

---

## 1. Ringkasan Eksekutif Audit

Audit mendalam dilakukan terhadap seluruh ekosistem **People Analytics**, **Workforce Analytics (G8)**, dan **Enterprise Group Dashboard (G14)** yang berjalan di atas migrasi `0001`–`0027`, kemudian ditingkatkan dan diverifikasi melalui migrasi aditif **`0028_g15b2_analytics_etl_reporting_hardening.sql`** serta pembaruan frontend pada `AdminAnalyticsPage.tsx`, `AdminWorkforceAnalyticsPage.tsx`, `WorkforceKpiCards.tsx`, `OvertimeAnalytics.tsx`, dan `AdminGroupDashboardPage.tsx`.

Seluruh temuan diklasifikasikan secara ketat menurut 6 kelas bukti: `PASS STATIC`, `PASS MOCKED UNIT TEST`, `PASS LIVE DATABASE`, `PASS AUTHENTICATED`, `PASS BROWSER E2E`, dan `PERFORMANCE BENCHMARK`.

---

## 2. Inventaris Celah Awal (Pre-0028) & Remedi

| ID | Area | Temuan Aktual pada Baseline `0001`–`0027` | Remedi pada G15-B.2 (`0028` + Frontend) | Status |
| :--- | :--- | :--- | :--- | :--- |
| `DEF-G15B2-01` (P1) | Group Dashboard | `get_group_dashboard` menghitung jumlah baris `leave_requests` (`count(*)`), bukan hari kerja cuti disetujui yang beririsan dengan rentang tanggal; belum ada filter tanggal/bulan/tahun/departemen/cabang/BU serta perbandingan departemen & tren bulanan. | Ditambahkan `get_group_dashboard_v2(uuid, uuid, date, date, uuid, uuid, uuid)` dengan perhitungan hari kerja aktual (`calc_leave_working_days`), panel `attendance_summary`, `leave_summary`, `department_comparison`, `monthly_trends`, dan `filter_options`; wrapper 2-arg `get_group_dashboard` tetap dipertahankan. | **CLOSED** |
| `DEF-G15B2-02` (P1) | HR Analytics (`get_hr_analytics`) | Pemeriksaan kesegaran (`freshness`) mengabaikan mutasi pada `employee_schedules`, `overtime_requests`, dan `attendance_correction_requests`, serta memicu false-stale pada departemen kosong; domain analitik karyawan, organisasi, cuti, lembur, dan payroll departemen belum lengkap. | Diperluas pada `0028`: freshness memeriksa seluruh sumber operasional + guard departemen kosong; menambahkan 6 domain Scope A (`employee_analytics`, `attendance_analytics`, `leave_analytics`, `overtime_analytics`, `workforce_distribution`, `payroll_analytics`) dan `currency` tanpa memutus kunci lama. | **CLOSED** |
| `DEF-G15B2-05` (P2) | Multi-Currency UI & Layout | `AdminWorkforceAnalyticsPage.tsx`, `OvertimeAnalytics.tsx`, dan `WorkforceKpiCards.tsx` masih meng-hardcode `IDR` / `formatIDRCompact()` meski perusahaan aktif adalah `PI-SG` (`SGD`); label `Departemen` di `AdminAnalyticsPage.tsx` tidak memakai `block` sehingga rapat terhadap `<select>`. | Semua komponen analitik menggunakan `formatCurrency` / `formatCurrencyCompact` berbasis `data.currency ?? activeCurrency` (`IDR` vs `SGD`), dan label `Departemen` menggunakan `display: block`. | **CLOSED** |
| `DEF-G15B2-06` (P2) | Workforce Analytics (`get_workforce_analytics`) | `dept_summary.absent_days` memakai `work_date < v_today`, sedangkan `summary.absences` memakai `NOT (work_date = v_today AND eff_sched_end_at >= v_now)` sehingga terjadi deviasi rekonsiliasi setelah jam pulang. | Disamakan memakai predikat cutoff identik + 1 `MATERIALIZED` CTE; terverifikasi live `sum(dept.absent_days) = 72 === summary.absences = 72`. | **CLOSED** |
| `DEF-G15B2-07` (P1) | Scope Isolation | `get_group_dashboard` mengizinkan `department_manager` (`P4`, scope `ENG`) melihat seluruh karyawan & departemen `PI-HQ`; `get_workforce_analytics` belum membatasi rincian `overtime_by_employee` terhadap `overtime.view`. | `get_group_dashboard_v2` membatasi output `department_manager` ketat ke departemen yang diotorisasi (`ENG`, 3 karyawan aktif, payroll `null`/`Terkunci`), menolak filter lintas departemen; `overtime_by_employee` digerbang `overtime.view`/`overtime.approve`. | **CLOSED** |

---

## 3. Matriks Cakupan 6 Domain Enterprise HR Analytics (Scope A)

| Domain | Metrik Terverifikasi | Sumber Kebenaran (PostgreSQL) | UI Tab / Halaman | Status Verifikasi |
| :--- | :--- | :--- | :--- | :--- |
| **1. Employee Analytics** | Total, Active, Inactive, New Hires, Turnover Rate & Count, Distribusi Status & Tipe Kerja, Pertumbuhan Bulanan 6 Bulan | `public.employees` (company-scoped) | `/admin/analytics` → `Karyawan & Organisasi` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |
| **2. Attendance Analytics** | Expected Workdays, Present, Late, Early Leave, Absent, Leave Days, Incomplete, Presence Rate %, Tren Mingguan, Distribusi Status | `public.attendance_daily_facts` (ETL) + `public.attendances` | `/admin/analytics` → `Ringkasan & Absensi` + `/admin/workforce-analytics` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |
| **3. Leave Analytics** | Total Pengajuan, Disetujui/Ditolak/Pending/Batal, Distribusi per Jenis Cuti, Saldo Ledger Aktif (Hak/Terpakai/Sisa), Tren Bulanan | `public.leave_requests` + `public.leave_balance_ledger` | `/admin/analytics` → `Cuti & Lembur` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |
| **4. Overtime Analytics** | Total Pengajuan, Disetujui/Ditolak/Pending, Jam Lembur Disetujui, Biaya Lembur per Mata Uang Perusahaan Aktif, Tren Bulanan | `public.overtime_requests` (hanya `status = 'approved'`) | `/admin/analytics` → `Cuti & Lembur` + `/admin/workforce-analytics` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |
| **5. Workforce & Org Analytics** | Distribusi Cabang, Unit Bisnis, Jabatan, Job Grade, Pergerakan/Penugasan (`employee_assignments`), Indikator Kinerja Departemen | `public.branches`, `business_units`, `job_positions`, `job_grades`, `employee_assignments`, `attendance_daily_facts` | `/admin/analytics` → `Karyawan & Organisasi` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |
| **6. Finalized Payroll Analytics** | Gross, Tunjangan, Potongan, Net, Breakdown per Departemen, Perbandingan Periode Terbaru vs Sebelumnya (**khusus `status = 'finalized'`**) | `public.payroll_periods` + `public.payroll_records` (snapshot final saja, mata uang perusahaan aktif) | `/admin/analytics` → `Payroll Final (IDR/SGD)` | `PASS LIVE DATABASE` · `PASS AUTHENTICATED` · `PASS BROWSER E2E` |

---

## 4. Verifikasi Enterprise Group Dashboard (Scope C)

- **Filter lengkap aktif & teruji:** Group, Company, Department, Branch, Business Unit, Date Range (`start_date`/`end_date`), Preset Bulan, Preset Tahun, dan Reset Filter.
- **Pemisahan Mata Uang Mutlak:** `PI-HQ` (`Rp28.250.000` IDR) dan `PI-SG` (`SGD 12.550` SGD) ditampilkan pada kartu mata uang terpisah dan kolom tabel masing-masing tanpa penjumlahan lintas mata uang ataupun konversi kurs otomatis.
- **Kepatuhan UI/UX (`UI_UX.md` v1.1):** Forest Green `#1C3829` & Warm Ivory `#F6F7F2`, nol decorative slop, nol angka palsu, nol overflow horizontal pada `1440px`, `1280px`, `768px`, dan `390px`.
