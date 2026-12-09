# PeopleInsight — Entity-Relationship Diagram (Final MVP)

> **Status:** Final MVP (Migrations `0001` s.d. `0005`)  
> **Acuan:** `docs/PRD_PeopleInsight.md` §6 (12 tabel aplikasi + 3 bucket privat `storage.objects`).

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

## 2. Daftar Migration & Tabel Terimplementasi

| Migration | Tabel / Bucket | Ringkasan Keamanan |
|---|---|---|
| `0001_g1_foundation.sql` | `profiles`, `departments`, `employees`, `office_locations` | RLS aktif; helper `is_admin()`, `current_employee_id()`, `is_active_employee()`, `today_wita()`; direct write dicabut. |
| `0002_g2_ess_documents.sql` | `employee_documents` + bucket `employee-documents` | Bucket privat (`<= 1 MB`, `JPG/PNG/PDF`); versioning append-only; signed URL `<= 60s`. |
| `0003_g3_attendance_leave.sql` | `attendances`, `leave_requests` + buckets `attendance-photos`, `leave-evidence` | Haversine server (`6371000` m, `accuracy <= 50 m`), lock per karyawan (`pg_advisory_xact_lock`), state machine izin terminal. |
| `0004_g4_payroll.sql` | `salary_components`, `payroll_periods`, `payroll_records` | Admin-only pada `salary_components`, own-finalized-only via `employee_has_finalized_payslip` pada slip, integer IDR & snapshot immutable. |
| `0005_g5_etl_analytics.sql` | `attendance_daily_facts`, `etl_runs` | Admin-only; `import_employee_rows` (anti-duplikat, no overwrite) dan `refresh_attendance_facts` (idempotent, advisory lock ETL). |
