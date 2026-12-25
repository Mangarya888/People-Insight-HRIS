# G15-B.2 — Enterprise Reporting & Export Acceptance Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Scope D (Reporting & Export Engine) & Scope E (Export Audit Trail)  
**Tanggal:** 20 Desember 2026  

---

## 1. Katalog 11 Laporan Enterprise (`public.get_hr_report`)

Migrasi `0028` memperluas `public.get_hr_report(p_report_type, p_start_date, p_end_date, p_department_id)` dari 4 laporan menjadi **11 laporan enterprise** dengan kontrol RBAC granular per kategori modul, isolasi `company_id` aktif, dan penyaringan PII sensitif (nol NIK, telepon, alamat rumah, rekening bank, foto selfie, atau koordinat GPS mentah):

| # | Kode Laporan (`p_report_type`) | Kategori | Judul UI | Izin Backend Wajib (`reports.export` +) | Hasil Uji Live (`P1`) | Hasil Uji RBAC (`P3` Finance) |
| :-: | :--- | :--- | :--- | :--- | :---: | :---: |
| 1 | `employees` | Employee | Data Master Karyawan | `employee.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 2 | `employee_movement` | Employee | Pergerakan & Penugasan Karyawan | `employee.view` + `organization.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 3 | `attendance_daily` | Attendance | Absensi Harian (WITA) | `attendance.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 4 | `attendance_summary` | Attendance | Ringkasan Absensi (ETL Facts) | `attendance.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 5 | `leave_summary` | Leave | Ringkasan Pengajuan Izin | `leave.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 6 | `leave_balance` | Leave | Saldo & Utilisasi Cuti (Ledger) | `leave.view` | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 7 | `overtime_summary` | Overtime | Laporan Lembur & Persetujuan | `overtime.view` / `overtime.approve` | **PASS** | **ALLOWED** |
| 8 | `payroll_final` | Payroll | Laporan Payroll Final (Simulasi) | `payroll.view` / `payroll.approve` | **PASS** (`Rp28.250.000` IDR / `SGD 12.550` SGD) | **ALLOWED** |
| 9 | `payroll_by_department` | Payroll | Payroll Final per Departemen | `payroll.view` / `payroll.approve` | **PASS** | **ALLOWED** |
| 10 | `executive_summary` | Management | Ringkasan Eksekutif SDM Bulanan | `reports.view` + (`employee.view` / `attendance.view`) | **PASS** | **BLOCKED (`FORBIDDEN`)** |
| 11 | `group_performance` | Management | Laporan Kinerja Grup Perusahaan | `reports.view` + (`employee.view` / `attendance.view`) | **PASS** | **BLOCKED (`FORBIDDEN`)** |

---

## 2. Format Ekspor Multi-Channel (Rp0 Zero-Paid-Dependency)

| Format | Implementasi | Keamanan & Kepatuhan | Bukti Verifikasi |
| :--- | :--- | :--- | :--- |
| **CSV (`.csv`)** | [`src/lib/csv.ts`](file:///c:/Users/angga/Downloads/PeopleInsight/src/lib/csv.ts) | Formula injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` → prefix `'`), UTF-8 BOM, escaping RFC-4180. | `PASS MOCKED UNIT TEST` + **Real Chrome download** (`laporan-payroll-final-2026-11-01-sd-2026-12-21.csv`, berisi `PI-001`) |
| **Excel (`.xlsx`)** | [`src/lib/xlsx.ts`](file:///c:/Users/angga/Downloads/PeopleInsight/src/lib/xlsx.ts) | Generator OOXML ZIP standar murni (0 library berbayar, Store + CRC32, 6 part OOXML `[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`, `xl/styles.xml`, `xl/worksheets/sheet1.xml`), sel numerik bertipe `t="n"`, header bergaya Forest Green, sanitasi kontrol karakter XML & netralisasi formula injection (`&apos;=...`). | `PASS MOCKED UNIT TEST` + **Real Chrome download** (`7.041 bytes`, valid ZIP header `PK\x03\x04`) |
| **PDF (`.pdf`)** | [`src/lib/reportPdf.ts`](file:///c:/Users/angga/Downloads/PeopleInsight/src/lib/reportPdf.ts) | Generator Landscape A4 berbasis `jsPDF` (existing dependency), pagination otomatis + repeating header, format mata uang dinamis `IDR`/`SGD`, label wajib `SIMULASI AKADEMIK`. | `PASS MOCKED UNIT TEST` (`>= 2` halaman untuk 32 baris) + **Real Chrome download** (`9.239 bytes`, valid PDF header `%PDF-`) |
| **Pratinjau In-App** | [`src/features/data-management/AdminDataPage.tsx`](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/data-management/AdminDataPage.tsx) | Tabel pratinjau terpaginasi (10 baris/halaman) sebelum unduh, menghormati filter tanggal/departemen/kategori aktif. | `PASS BROWSER E2E` (`J2_3`: memuat baris `payroll_final` live) |

---

## 3. Remedi Filter Tanggal Payroll (`DEF-G15B2-04`)

- Sebelum `0028`, `get_hr_report('payroll_final', '2026-10-01', '2026-10-31', NULL)` mengabaikan rentang tanggal sehingga tetap mengembalikan payroll `2026-11`, dan tidak menyertakan kolom `currency`.
- Setelah `0028`:
  - `get_hr_report('payroll_final', '2026-10-01', '2026-10-31', NULL)` mengembalikan **`0` baris** (`PASS LIVE DATABASE` & `PASS AUTHENTICATED [D:D2]`).
  - `get_hr_report('payroll_final', '2026-11-01', '2026-12-21', NULL)` untuk `PI-HQ` mengembalikan `4` baris `IDR` berjumlah net tepat **`Rp28.250.000`**; untuk `PI-SG` mengembalikan `2` baris `SGD` berjumlah net tepat **`SGD 12.550`** dengan `0` baris `IDR`.

---

## 4. Audit Trail Ekspor Append-Only (`public.report_export_logs`)

- Setiap aksi `preview`, `csv`, `xlsx`, dan `pdf` dicatat melalui RPC `public.log_report_export(...)` ke tabel **`public.report_export_logs`**.
- **Immutability:** Trigger `trg_report_export_logs_immutable` menolak segala `UPDATE`/`DELETE` di level PostgreSQL (`AUDIT_LOG_IMMUTABLE`), bahkan oleh owner/trigger test; `REVOKE ALL` untuk `INSERT/UPDATE/DELETE` langsung dari `authenticated` (wajib lewat RPC).
- **Isolasi Tenant:** RLS `report_export_logs_select_company` memastikan `P7` (`PI-SG`) melihat **`0`** baris log ekspor milik `PI-HQ` (`PASS AUTHENTICATED [E:E1]`).
- **Tampilan UI:** Terverifikasi live pada `/admin/data` (`J2_5` & `j5_finance_reports_1440px.png`), menampilkan timestamp WITA, jenis laporan, format (`PREVIEW`/`CSV`/`XLSX`/`PDF`), jumlah baris, dan status.
