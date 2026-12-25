# PeopleInsight HRIS 2.0 — Enterprise Data Model (G13A)

> **Status:** `IMPLEMENTED AT SOURCE-CODE LEVEL (G13B–G14)` — Migrasi `0012`–`0016` telah dibuat secara aditif; eksekusi DB lokal ditangguhkan hingga fase verifikasi G9.
> **Prinsip:** Seluruh tabel baru bersifat **aditif**, memakai UUID PK (`gen_random_uuid()`), `ON DELETE RESTRICT` untuk integritas historis, serta RLS aktif pada setiap tabel bisnis.

---

## 1. Hubungan Entitas Utama (ERD Konseptual Enterprise)

```mermaid
erDiagram
    companies ||--o{ company_configs : has
    companies ||--o{ business_units : contains
    companies ||--o{ branches : operates
    companies ||--o{ departments : owns
    companies ||--o{ job_grades : defines
    companies ||--o{ job_positions : defines
    companies ||--o{ employee_company_memberships : scopes

    branches ||--o| office_locations : links_geofence
    business_units ||--o{ departments : groups
    departments ||--o{ departments : parent_dept
    job_grades ||--o{ job_positions : classifies

    employees ||--o{ employee_company_memberships : belongs_to
    employees ||--o{ employee_assignments : holds
    departments ||--o{ employee_assignments : hosts
    branches ||--o{ employee_assignments : locates
    job_positions ||--o{ employee_assignments : assigns
    employees ||--o{ reporting_lines : subordinate
    employees ||--o{ reporting_lines : supervisor

    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : included_in
    profiles ||--o{ user_role_assignments : assigned
    roles ||--o{ user_role_assignments : role_ref
    profiles ||--o{ permission_delegations : delegates

    approval_workflows ||--o{ approval_workflow_steps : defines
    approval_workflows ||--o{ approval_instances : instantiates
    approval_instances ||--o{ approval_step_decisions : records
```

---

## 2. Spesifikasi Tabel Rancangan Baru

### Kelompok A — Multi-Company Foundation (Diaktifkan penuh pada Fase Multi-Company)

| Tabel | Kolom Kunci & Tipe Utama | Constraint & Catatan Integritas |
|---|---|---|
| `companies` | `id uuid PK`, `code text`, `legal_name text`, `display_name text`, `tax_id_demo text`, `timezone text DEFAULT 'Asia/Makassar'`, `currency text DEFAULT 'IDR'`, `is_active boolean DEFAULT true`, `created_at`, `updated_at` | `UNIQUE(code)`; hanya data legal sintetis untuk keperluan demo; `timezone` & `currency` eksplisit per entitas. |
| `company_configs` | `id uuid PK`, `company_id uuid FK -> companies(id)`, `default_work_start time`, `default_work_end time`, `default_late_grace_minutes int`, `allow_cross_dept_assignments boolean`, `require_finance_overtime_approval boolean`, `updated_at` | `UNIQUE(company_id)`; menyediakan konfigurasi kebijakan tingkat perusahaan. |
| `employee_company_memberships` | `id uuid PK`, `employee_id uuid FK -> employees(id)`, `company_id uuid FK -> companies(id)`, `is_home_company boolean`, `effective_from date`, `effective_to date`, `status text` | Exclusion constraint (`btree_gist`) mencegah 2 `is_home_company = true` bertumpuk pada rentang tanggal yang sama; tidak memaksa pengisian sebelum fase migrasi perusahaan dijalankan. |

### Kelompok B — Organization Intelligence (`G13B`)

| Tabel | Kolom Kunci & Tipe Utama | Constraint & Catatan Integritas |
|---|---|---|
| `business_units` | `id uuid PK`, `company_id uuid NULL FK -> companies(id)`, `code text`, `name text`, `head_employee_id uuid NULL FK -> employees(id)`, `is_active boolean`, `created_at`, `updated_at` | `UNIQUE(COALESCE(company_id, zero_uuid), code)`; opsional saat single-company, siap diikat ke `company_id` saat multi-company aktif. |
| `branches` | `id uuid PK`, `company_id uuid NULL FK -> companies(id)`, `office_location_id uuid NULL FK -> office_locations(id)`, `code text`, `name text`, `city text`, `timezone text DEFAULT 'Asia/Makassar'`, `is_headquarters boolean`, `is_active boolean`, `created_at`, `updated_at` | Mengaitkan lokasi fisik dengan `office_locations` tanpa merusak singleton `0001` sebelum multi-branch geofence diaktifkan. |
| `job_grades` | `id uuid PK`, `company_id uuid NULL FK -> companies(id)`, `code text`, `name text`, `grade_level integer`, `min_salary_band bigint NULL`, `max_salary_band bigint NULL`, `is_active boolean` | `grade_level BETWEEN 1 AND 99`; band gaji bersifat referensi admin (integer IDR, tanpa eksposur ke sesama karyawan). |
| `job_positions` | `id uuid PK`, `company_id uuid NULL FK -> companies(id)`, `department_id uuid NULL FK -> departments(id)`, `job_grade_id uuid NULL FK -> job_grades(id)`, `code text`, `title text`, `is_managerial boolean DEFAULT false`, `is_active boolean` | Sumber struktur jabatan terstandar; menyinkronkan label ke `employees.position` pada penugasan utama. |
| `employee_assignments` | `id uuid PK`, `employee_id uuid FK -> employees(id)`, `assignment_type text CHECK ('primary','secondary','acting')`, `company_id uuid NULL FK -> companies(id)`, `business_unit_id uuid NULL FK -> business_units(id)`, `department_id uuid FK -> departments(id)`, `branch_id uuid NULL FK -> branches(id)`, `job_position_id uuid NULL FK -> job_positions(id)`, `effective_from date`, `effective_to date`, `allocation_pct integer DEFAULT 100`, `is_active boolean` | `allocation_pct BETWEEN 1 AND 100`; tepat satu penugasan `primary` aktif per karyawan pada satu tanggal (via exclusion constraint `btree_gist`); perubahan `primary` otomatis menyinkronkan `employees.department_id` & `employees.position`. |
| `reporting_lines` | `id uuid PK`, `employee_id uuid FK -> employees(id)`, `manager_employee_id uuid FK -> employees(id)`, `line_type text CHECK ('solid','dotted')`, `department_id uuid NULL FK -> departments(id)`, `effective_from date`, `effective_to date` | `CHECK (employee_id <> manager_employee_id)`; `solid` wajib anti-siklus ter-serialisasi (konsisten dengan `0006`) dan disinkronkan ke `employees.manager_id`. |

### Kelompok C — Fine-Grained RBAC (`G13C`)

| Tabel | Kolom Kunci & Tipe Utama | Constraint & Catatan Integritas |
|---|---|---|
| `roles` | `id uuid PK`, `code text UNIQUE`, `name text`, `hierarchy_rank integer`, `is_system boolean`, `description text` | Role sistem tidak dapat dihapus; mendukung ranking hierarki agar pemegang role rendah tidak bisa memodifikasi role lebih tinggi. |
| `permissions` | `id uuid PK`, `code text UNIQUE`, `module text`, `resource text`, `action text`, `description text` | Katalog statis/terkelola misalnya `org.department.write`, `payroll.period.finalize`, `leave.request.approve_hr`. |
| `role_permissions` | `role_id uuid FK -> roles(id)`, `permission_id uuid FK -> permissions(id)` | `PK(role_id, permission_id)`; hanya dapat diubah oleh `super_admin` melalui RPC audit. |
| `user_role_assignments` | `id uuid PK`, `profile_id uuid FK -> profiles(id)`, `role_id uuid FK -> roles(id)`, `scope_type text CHECK ('global','company','business_unit','department','branch')`, `scope_id uuid NULL`, `effective_from date`, `effective_to date`, `is_active boolean` | `CHECK ((scope_type = 'global' AND scope_id IS NULL) OR (scope_type <> 'global' AND scope_id IS NOT NULL))`. |
| `permission_delegations` | `id uuid PK`, `delegator_profile_id uuid FK -> profiles(id)`, `delegate_profile_id uuid FK -> profiles(id)`, `role_assignment_id uuid FK -> user_role_assignments(id)`, `valid_from timestamptz`, `valid_until timestamptz`, `revoked_at timestamptz`, `reason text` | `CHECK (delegator_profile_id <> delegate_profile_id)` & `CHECK (valid_until > valid_from)`; mencegah delegasi ulang (*re-delegation*). |

### Kelompok D — Configurable Approval Engine (`G13D`)

| Tabel | Kolom Kunci & Tipe Utama | Constraint & Catatan Integritas |
|---|---|---|
| `approval_workflows` | `id uuid PK`, `company_id uuid NULL FK -> companies(id)`, `module_code text CHECK ('leave','overtime','attendance_correction','payroll_adjustment')`, `name text`, `priority integer`, `condition_json jsonb`, `is_active boolean`, `version integer` | Memungkinkan aturan berbeda per perusahaan/departemen/jenis cuti atau ambang durasi lembur; versi immutable setelah dipakai transaksi. |
| `approval_workflow_steps` | `id uuid PK`, `workflow_id uuid FK -> approval_workflows(id)`, `step_order integer`, `approver_type text CHECK ('solid_manager','department_head','hr','finance','role','specific_employee')`, `approver_role_code text NULL`, `approver_employee_id uuid NULL`, `sla_hours integer NULL`, `escalation_target_type text NULL`, `allow_delegation boolean DEFAULT true` | `UNIQUE(workflow_id, step_order)`. |
| `approval_instances` | `id uuid PK`, `workflow_id uuid FK -> approval_workflows(id)`, `module_code text`, `entity_id uuid`, `requester_employee_id uuid FK -> employees(id)`, `current_step_order integer`, `overall_status text CHECK ('pending','returned','approved','rejected','cancelled')`, `created_at`, `completed_at` | `UNIQUE(module_code, entity_id)`; menjadi sumber status kanonik untuk pengajuan baru yang memakai engine G13D. |
| `approval_step_decisions` | `id uuid PK`, `instance_id uuid FK -> approval_instances(id)`, `step_order integer`, `expected_approver_profile_id uuid NULL`, `actual_actor_profile_id uuid FK -> profiles(id)`, `delegated_from_profile_id uuid NULL`, `decision text CHECK ('submitted','resubmitted','approved','rejected','returned','escalated','cancelled')`, `note text`, `created_at timestamptz` | **Append-only** (trigger `BEFORE UPDATE OR DELETE` memblokir mutasi), `ON DELETE RESTRICT`. |

---

## 3. Perubahan Aditif pada Tabel Eksisting (Bertahap)

| Tabel Eksisting | Perubahan Kolom Direncanakan | Kapan Dilakukan | Dampak terhadap `0001`–`0011` |
|---|---|---|---|
| `departments` | `company_id uuid NULL`, `business_unit_id uuid NULL`, `branch_id uuid NULL`, `parent_department_id uuid NULL`, `head_employee_id uuid NULL` | `G13B` (tanpa `company_id` NOT NULL) + Multi-Company | Nullable; query G1–G8 tetap berjalan tanpa perubahan. |
| `employees` | `primary_assignment_id uuid NULL`, `job_grade_id uuid NULL`, `job_position_id uuid NULL`, `home_branch_id uuid NULL`, `company_id uuid NULL` | `G13B` (job/branch/assignment) + Multi-Company (`company_id`) | `employees.department_id`, `position`, dan `manager_id` tetap disinkronkan agar RPC G1–G8 tetap kompatibel 100%. |
| `leave_requests`, `overtime_requests`, `attendance_correction_requests` | `approval_instance_id uuid NULL REFERENCES public.approval_instances(id)` | `G13D` | Opsional/nullable; baris historis tetap menggunakan alur lama, baris baru dapat terhubung ke `approval_instances`. |
| `payroll_periods`, `leave_policies`, `overtime_policies`, `workforce_policies` | `company_id uuid NULL` | Fase Multi-Company | Baru ditambahkan setelah `companies` diisi melalui skrip backfill terkontrol. |
