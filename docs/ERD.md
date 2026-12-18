# PeopleInsight — Entity-Relationship Diagram (Final MVP)

> **Status:** Model aplikasi HRIS 2.0 sesuai PRD v1.1; migration `0007` dan SQL acceptance tetap perlu diverifikasi pada database development/test.
> **Acuan:** `docs/PRD_PeopleInsight.md` §6 (20 tabel aplikasi + 3 bucket privat `storage.objects`).

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : maps_to
    PROFILES |o--o| EMPLOYEES : linked_account
    DEPARTMENTS ||--o{ EMPLOYEES : contains
    EMPLOYEES |o--o{ EMPLOYEES : manages
    EMPLOYEES ||--o{ ATTENDANCES : records
    OFFICE_LOCATIONS ||--o{ ATTENDANCES : validates
    DEPARTMENTS ||--o{ ATTENDANCES : department_snapshot
    EMPLOYEES ||--o{ LEAVE_REQUESTS : submits
    EMPLOYEES |o--o{ LEAVE_REQUESTS : assigned_manager
    PROFILES ||--o{ LEAVE_REQUESTS : reviews
    LEAVE_REQUESTS ||--o{ LEAVE_APPROVAL_LOGS : logs
    PROFILES ||--o{ LEAVE_APPROVAL_LOGS : acts_as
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
    LEAVE_TYPES ||--o{ LEAVE_POLICIES : configures
    LEAVE_POLICIES ||--o{ LEAVE_POLICY_ELIGIBILITIES : defines
    DEPARTMENTS |o--o{ LEAVE_POLICY_ELIGIBILITIES : scopes
    LEAVE_POLICIES ||--o{ EMPLOYEE_LEAVE_POLICIES : assigned
    LEAVE_TYPES ||--o{ EMPLOYEE_LEAVE_POLICIES : assigns
    EMPLOYEES ||--o{ EMPLOYEE_LEAVE_POLICIES : receives
    PROFILES |o--o{ EMPLOYEE_LEAVE_POLICIES : assigns
    LEAVE_TYPES ||--o{ LEAVE_BALANCE_LEDGER : accounts
    LEAVE_POLICIES |o--o{ LEAVE_BALANCE_LEDGER : records_policy
    LEAVE_REQUESTS |o--o{ LEAVE_BALANCE_LEDGER : records_request
    EMPLOYEES ||--o{ LEAVE_BALANCE_LEDGER : owns
    LEAVE_BALANCE_LEDGER ||--o{ LEAVE_BALANCE_LEDGER : derives_from
    EMPLOYEES ||--o{ LEAVE_BALANCE_ALLOCATIONS : owns
    LEAVE_TYPES ||--o{ LEAVE_BALANCE_ALLOCATIONS : allocates
    LEAVE_BALANCE_LEDGER ||--o{ LEAVE_BALANCE_ALLOCATIONS : links_entries
    LEAVE_BALANCE_ALLOCATIONS ||--o{ LEAVE_BALANCE_ALLOCATION_REVERSALS : reverses
    LEAVE_BALANCE_LEDGER ||--o{ LEAVE_BALANCE_ALLOCATION_REVERSALS : records_reversal
```

## 2. Daftar Migration & Tabel Terimplementasi

| Migration | Tabel / Bucket | Ringkasan Keamanan |
|---|---|---|
| `0001_g1_foundation.sql` | `profiles`, `departments`, `employees`, `office_locations` | RLS aktif; helper `is_admin()`, `current_employee_id()`, `is_active_employee()`, `today_wita()`; direct write dicabut. |
| `0002_g2_ess_documents.sql` | `employee_documents` + bucket `employee-documents` | Bucket privat (`<= 1 MB`, `JPG/PNG/PDF`); versioning append-only; signed URL `<= 60s`. |
| `0003_g3_attendance_leave.sql` | `attendances`, `leave_requests` + buckets `attendance-photos`, `leave-evidence` | Haversine server (`6371000` m, `accuracy <= 50 m`), lock per karyawan (`pg_advisory_xact_lock`), state machine izin terminal. |
| `0004_g4_payroll.sql` | `salary_components`, `payroll_periods`, `payroll_records` | Admin-only pada `salary_components`, own-finalized-only via `employee_has_finalized_payslip` pada slip, integer IDR & snapshot immutable. |
| `0005_g5_etl_analytics.sql` | `attendance_daily_facts`, `etl_runs` | Admin-only; `import_employee_rows` (anti-duplikat, no overwrite) dan `refresh_attendance_facts` (idempotent, advisory lock ETL). |
| `0006_manager_hierarchy_leave_approval.sql` | `employees.manager_id`, `leave_requests` (2-tahap), `leave_approval_logs` | Anti-siklus hierarki ter-serialisasi, snapshot `assigned_manager_id`, log append-only `ON DELETE RESTRICT`, RLS manajer & `leave-evidence` terisolasi. |
| `0007_advanced_leave_management.sql` | `leave_types`, `leave_policies`, `leave_policy_eligibilities`, `employee_leave_policies`, `leave_balance_ledger`, `leave_balance_allocations`, `leave_balance_allocation_reversals` | Kebijakan cuti berversi (immutability penuh termasuk `effective_to` & `deducts_balance`), anti-overlap assignment (`btree_gist`), validasi batas penuh (`POLICY_BOUNDARY_CROSSED`), buku besar saldo immutable + alokasi FEFO sadar-tanggal (`leave_working_dates`) + reversal terikat alokasi asal + carry-forward seimbang (`cf_out`/`cf_in`/`cf_exp`). |

Baseline terdiri dari 12 tabel aplikasi; migration 0006 menambah `leave_approval_logs` dan migration 0007 menambah tujuh tabel, sehingga total model menjadi 20 tabel aplikasi. Daftar dan relasi ini mendeskripsikan source/migrations; bukan bukti bahwa migrations sudah diterapkan pada project tertentu.
