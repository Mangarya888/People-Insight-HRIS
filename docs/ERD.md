# PeopleInsight — Conceptual ERD Draft (G0)

> **Status:** Draft Konseptual (Gate G0) — belum ada migration SQL yang dijalankan.  
> **Acuan:** `docs/PRD_PeopleInsight.md` §6 (12 tabel aplikasi + `auth.users` & `storage.objects`).

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : maps_to
    PROFILES |o--o| EMPLOYEES : linked_account
    DEPARTMENTS ||--o{ EMPLOYEES : contains
    EMPLOYEES ||--o{ ATTENDANCES : records
    OFFICE_LOCATIONS ||--o{ ATTENDANCES : validates
    DEPARTMENTS ||--o{ ATTENDANCES : department_snapshot
    EMPLOYEES ||--o{ LEAVE_REQUESTS : submits
    PROFILES ||--o{ LEAVE_REQUESTS : reviews
    EMPLOYEES ||--o{ EMPLOYEE_DOCUMENTS : uploads
    PROFILES ||--o{ EMPLOYEE_DOCUMENTS : reviews
    EMPLOYEES ||--o{ SALARY_COMPONENTS : has_versions
    PAYROLL_PERIODS ||--o{ PAYROLL_RECORDS : contains
    PROFILES ||--o{ PAYROLL_PERIODS : finalizes
    EMPLOYEES ||--o{ PAYROLL_RECORDS : receives
    DEPARTMENTS ||--o{ PAYROLL_RECORDS : department_snapshot
    EMPLOYEES ||--o{ ATTENDANCE_DAILY_FACTS : aggregates
    DEPARTMENTS ||--o{ ATTENDANCE_DAILY_FACTS : groups
    PROFILES ||--o{ ETL_RUNS : triggers
```

## 2. Ringkasan Entitas & Kunci Integritas

| Kelompok | Tabel | Kunci & Aturan Utama |
|---|---|---|
| **Identitas & Master** | `profiles`, `departments`, `employees`, `office_locations` | `profiles.role` (`admin`/`employee`) immutable dari client; `employees.profile_id` nullable & unique; `employees.employee_code` unique; `departments.is_active` soft-deactivate; `office_locations` singleton aktif (WITA). |
| **Operasional Harian** | `attendances`, `leave_requests`, `employee_documents` | `attendances` unique `(employee_id, work_date)` + path foto unik lintas kolom + snapshot kantor/jadwal; `leave_requests` state terminal (`approved`/`rejected`/`cancelled`); `employee_documents` unique `(employee_id, document_type, version)` dengan versi lama immutable. |
| **Payroll Simulasi** | `salary_components`, `payroll_periods`, `payroll_records` | `salary_components` unique `(employee_id, effective_from)` (hari ke-1 bulan); `payroll_periods` unique `period_start` (bulan selesai WITA); `payroll_records` unique `(period_id, employee_id)`, integer IDR, snapshot lengkap, immutable setelah `finalized` kecuali `payment_status`. |
| **Data Engineering** | `attendance_daily_facts`, `etl_runs` | `attendance_daily_facts` PK `(employee_id, work_date)` admin-only, rebuild idempotent dengan advisory lock; `etl_runs` mencatat audit import/ETL tanpa PII mentah. |

## 3. Alur Pengguna Inti (User Flows G0)

1. **Login & Redirect Berbasis Role:** Pengguna masuk via email/password -> sesi & role diverifikasi server -> `admin` ke `/admin/dashboard`, `employee` ke `/employee/dashboard` (atau `/403` jika akses lintas role; akun `inactive` dipaksa logout).
2. **Manajemen Karyawan & Departemen (HR):** HR menambah/mengedit master karyawan, menautkan akun terprovision, dan mengelola departemen tanpa hard-delete.
3. **Absensi Mandiri (Employee Mobile-First):** Beranda menampilkan status hari ini tanpa meminta izin perangkat otomatis -> pengguna membuka Absensi -> periksa lokasi (Haversine server) -> kamera depan -> preview/retake -> kirim -> konfirmasi jam server WITA.
4. **Payroll Simulasi (HR -> Employee):** Setup komponen gaji -> pilih bulan selesai -> generate draft -> review/adjust bonus, lembur, potongan -> finalisasi & publikasi -> karyawan mengunduh slip PDF berlabel `SIMULASI`.
5. **People Analytics & ETL (HR):** Filter rentang & departemen -> cek indikator freshness/stale -> jalankan `Refresh analytics` (Pipeline B) -> pantau KPI, grafik, tabel alternatif, dan ekspor CSV aman.
