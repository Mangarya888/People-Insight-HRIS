# G15-B.2 — Enterprise Security & RBAC Verification Report

**Proyek:** PeopleInsight Enterprise HRIS 2.0  
**Fase:** MASTER TASK G15-B.2 — Scope H (8-Persona Security, RLS, Tenant Isolation & Audit Integrity)  
**Tanggal:** 20 Desember 2026  
**Metode Pengujian:** Real Supabase Auth JWT + `ANON_KEY` terhadap `http://127.0.0.1:54321` (**NOL `service_role` pada seluruh assertion keamanan**) + PostgreSQL `17.12` Catalog Audit + Real Chrome `159.0.8154.112` Route Guard E2E.

---

## 1. Audit Katalog Keamanan PostgreSQL `17.12` (PASS LIVE DATABASE)

| Kontrol Keamanan | Target | Observasi Aktual (Post-`0028`) | Status |
| :--- | :--- | :--- | :---: |
| Row Level Security (`public.*`) | 100% tabel aktif | **`53/53` tabel aktif RLS** (termasuk tabel baru `public.report_export_logs`) | **PASS** |
| `SECURITY DEFINER` `search_path` | 100% kosong (`""`) | **`152/152` fungsi** (`+5` fungsi baru/diperbarui pada `0028`) | **PASS** |
| Private Storage Buckets | 100% non-public | **`4/4` bucket privat** (`0` public bucket) | **PASS** |
| Public Schema Constraints | `0` unvalidated | **`0` unvalidated di `public`** (1 constraint internal Supabase `realtime.messages` di luar `public`) | **PASS** |
| Migrasi Aditif Murni | `0001`–`0027` utuh | **`28/28` migrasi terpasang**, `git status` membuktikan `0001`–`0027` tidak tersentuh | **PASS** |
| Isolasi Lingkungan Lokal | Localhost only | `API_URL = http://127.0.0.1:54321`, `PG = 127.0.0.1:54322`, `docker context = desktop-linux`, `linked_project = False`, `.env.local` tidak dibaca | **PASS** |

---

## 2. Matriks Pengujian Keamanan 8 Persona (`29/29 PASS AUTHENTICATED`)

Dieksekusi melalui `scratch/run_g15b2_auth_security_e2e.mjs` menggunakan real `signInWithPassword` JWT + `ANON_KEY`:

| Persona | Peran & Cakupan | ETL (`refresh_attendance_facts*`) | HR & Workforce Analytics | Group Dashboard v2 | 11 Laporan (`get_hr_report`) | Direct Table Writes & Tenant Isolation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`P0`** | `super_admin` (Global) | Diotorisasi | Lintas entitas sesuai active company | **PASS (`C1`)**: `2` perusahaan (`PI-HQ` `Rp28.250.000`, `PI-SG` `SGD 12.550` terpisah) | Diotorisasi | RLS & audit intact |
| **`P1`** | `admin` Legacy `PI-HQ` | **PASS (`A1`, `A2`)**: `full` (`157` rows, `18ms`) & `incremental` (`78` rows) | **PASS (`B1`, `B3`, `B6`)**: `IDR` saja; `p_department_id` `PI-SG` ditolak `CROSS_COMPANY_FORBIDDEN` | **PASS (`C3`)**: Hanya `PI-HQ`; filter `PI-SG` ditolak `FORBIDDEN` | **PASS (`D1`, `D2`)**: `11/11` laporan lulus, `0` PII/GPS mentah, Oct 2026 payroll = `0` baris | **PASS (`E2_1..3`)**: Direct INSERT/UPDATE/DELETE pada `attendance_daily_facts`, `etl_runs`, `report_export_logs` ditolak PostgreSQL (`permission denied`) |
| **`P3`** | `finance_approver` (`PI-HQ`) | **PASS (`A4_1`)**: Ditolak `FORBIDDEN` | Akses finansial sesuai izin | Tanpa data PII non-finansial | **PASS (`D4`)**: `payroll_final`, `payroll_by_department`, `overtime_summary` **ALLOWED**; `employees`, `attendance_daily`, `leave_balance` **FORBIDDEN** | UI menyembunyikan tab `Import CSV`, `Pipeline ETL`, & laporan non-finansial (`J5_1`) |
| **`P4`** | `department_manager` (`PI-HQ`, `ENG` only) | **PASS (`A4_2`)**: Ditolak `FORBIDDEN` | **PASS (`B4`)**: `ENG` diizinkan (`payroll=null`), company-wide & `OPS` **FORBIDDEN** | **PASS (`C4`, `DEF-G15B2-07`)**: Hanya `ENG` (`3` aktif, `1` dept, `payroll=null`/`Terkunci`), filter `OPS` **FORBIDDEN** | **PASS (`D5`)**: Ditolak `FORBIDDEN` (tidak memiliki `reports.export`); `/admin/data` → `/403` (`J6_2`) | Isolasi departemen terbukti di SQL + API + Browser |
| **`P5`** | `employee_self` (`PI-HQ`) | **PASS (`A4_3`)**: Ditolak `FORBIDDEN` | **PASS (`B5_1`)**: Ditolak `FORBIDDEN` | **PASS (`C5`)**: Ditolak `FORBIDDEN` | **PASS (`D5`)**: Ditolak `FORBIDDEN` | **PASS (`E2_4`)**: `report_export_logs` = `0` rows; `/admin/analytics`, `/admin/group-dashboard`, `/admin/data` → `/403` (`J7_1`) |
| **`P7`** | `company_admin` (`PI-SG` only) | **PASS (`A3`)**: `full` `PI-SG` (`71` rows, `6ms`) | **PASS (`B2`, `B6`)**: `SGD` saja; `p_department_id` `PI-HQ` ditolak `CROSS_COMPANY_FORBIDDEN` | **PASS (`C3`)**: Hanya `PI-SG`; filter `PI-HQ` ditolak `FORBIDDEN` | **PASS (`D3`)**: `payroll_final` ketat `SGD 12.550` (`0` baris `IDR`) | **PASS (`E1`)**: Melihat `0` `report_export_logs` & `0` `etl_runs` milik `PI-HQ` |
| **`P8`** | `employee_self` (`PI-SG`) | **PASS (`A4_4`)**: Ditolak `FORBIDDEN` | **PASS (`B5_2`)**: Ditolak `FORBIDDEN` | **PASS (`C5`)**: Ditolak `FORBIDDEN` | Ditolak `FORBIDDEN` | Nol kebocoran lintas tenant |
| **`P9`** | Dual-Company Admin (`PI-HQ` + `PI-SG`) | Diotorisasi per active company | **PASS (`J4_1`, `J4_2`)**: Switch `PI-HQ → PI-SG` me-reload Analytics & Workforce Analytics penuh ke `SGD` tanpa sisa cache `IDR` | **PASS (`C2`)**: Melihat tepat `2` perusahaan terotorisasi | Diotorisasi per active company | Switching kembali ke `PI-HQ` bersih |

---

## 3. Proteksi Ekspor & Audit Log

1. **Zero Formula Injection (CSV & XLSX):** Karakter awalan `=`, `+`, `-`, `@`, `\t`, `\r` dinetralkan dengan prefix `'` (dan XML-escaped `&apos;` di dalam OOXML `.xlsx`).
2. **Zero Raw PII / GPS Leakage:** Seluruh 11 tipe laporan di `get_hr_report` diverifikasi secara terprogram (`D1`) tidak memuat kolom `national_id`, `phone`, `address`, `bank_account`, `checkin_lat`, `checkin_lng`, `checkout_lat`, `checkout_lng`, `photo_path`, maupun alasan medis sensitif.
3. **Append-Only Export Audit Trail:** `public.report_export_logs` tidak dapat dimodifikasi atau dihapus (`BEFORE UPDATE OR DELETE` trigger `prevent_report_export_log_mutation` melempar `AUDIT_LOG_IMMUTABLE`), terverifikasi live di `g15b2_analytics_etl_reporting_acceptance.sql`.
