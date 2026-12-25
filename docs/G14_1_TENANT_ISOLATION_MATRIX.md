# G14.1 — Post-Remediation Tenant Isolation Matrix

> **Acuan:** Migrasi `0016` + `0017_g14_1_tenant_isolation_hardening.sql` (seluruh kebijakan RLS, Storage, trigger FK, dan RPC operasional).

---

## 1. Matriks Otorisasi Persona vs Batas Tenant

| Persona | `company_groups` | `companies` | Data Operasional Co A (`PI-HQ`) | Data Operasional Co B (`PI-SG`) | Payroll & Group Cost | G13D Approval Engine |
|---|---|---|---|---|---|---|
| **Global `super_admin` (eksplisit)** | Semua grup (baca & buat baru) | Semua perusahaan (termasuk reaktivasi nonaktif) | Aktif bila `active_company_id = Co A` | Aktif bila `active_company_id = Co B` | Penuh (dipisah per mata uang ISO) | Penuh sesuai `active_company_id` |
| **Group 1 `group_admin`** | Hanya Grup 1 (edit Grup 1; tolak Grup 2 & buat grup baru) | Semua perusahaan aktif di Grup 1 (+ reaktivasi di Grup 1) | Aktif bila `active_company_id = Co A` | Ditolak (`FORBIDDEN`) jika Co B di Grup 2 | Hanya perusahaan Grup 1 dengan izin payroll | Terisolasi ke perusahaan aktif di Grup 1 |
| **Legacy Admin (`profiles.role='admin'`, 0 RBAC)** | Hanya Grup 1 (read-only) | Hanya default `PI-HQ` (rank cap `80`) | Penuh pada `PI-HQ` (kompatibel G1–G8) | **Ditolak total** (`F01`/`F14`) | Hanya `PI-HQ` | Hanya `PI-HQ` |
| **Company A `company_admin`** | Grup 1 (read-only) | Hanya Co A (tanpa buat Grup/Co baru) | Penuh saat aktif di Co A | **Ditolak total** (RLS + RPC + UI) | Hanya Co A | Hanya Co A |
| **Dual-Company Admin (Co A & Co B)** | Grup terkait (read-only) | Co A & Co B (bisa switch) | Hanya saat `active_company_id = Co A` (`F10`) | Hanya saat `active_company_id = Co B` (`F10`) | Terisolasi per perusahaan aktif | Terisolasi per perusahaan aktif |
| **Company A `finance_approver`** | Grup 1 (read-only) | Hanya Co A | Hanya Payroll & agregat lembur Co A (**PII dokumen/foto/master diblokir**) | **Ditolak total** | Payroll Co A & total grup Co A saja | Hanya modul `payroll`/`overtime` Co A |
| **Company A `hr_manager` / `department_manager` (non-payroll)** | Grup 1 (read-only) | Hanya Co A | Sesuai scope dept/cabang di Co A | **Ditolak total** | **Dimasker (`NULL` / `Terkunci`)** di Group Dashboard (`F09`) | Sesuai peran & delegasi dalam Co A saja |
| **Employee (`employee_self`)** | Grup perusahaan sendiri (read-only) | Perusahaan sendiri saja | Data pribadi sendiri (`ESS`) & bawahan tertunjuk dalam Co A | **Ditolak total** | Slip gaji final pribadi Co A saja | Pengajuan sendiri & tugas approver Co A saja |

---

## 2. Cakupan Isolasi 52 Tabel `public.*` & 4 Bucket Storage

| Kategori | Tabel / Objek | Mekanisme Isolasi Pasca-0017 |
|---|---|---|
| **Identitas & Tenant Inti (6)** | `company_groups`, `companies`, `company_configs`, `user_company_memberships`, `employee_company_memberships`, `profiles` | `is_explicit_global_super_admin` + `can_access_company` + `current_active_company_id` (`0016`/`0017`) |
| **Master & Organisasi (12)** | `departments`, `employees`, `office_locations`, `business_units`, `branches`, `job_grades`, `job_positions`, `leave_types`, `leave_policies`, `workforce_policies`, `shifts`, `shift_templates`, `overtime_policies` (13 tabel) | RLS `company_id = current_active_company_id() AND can_access_company(company_id)` + trigger `sync_company_id_from_active_context` + trigger FK lintas perusahaan (`F02`, `F04`, `F08`, `F10`) |
| **Transaksi Karyawan (13)** | `employee_documents`, `attendances`, `leave_requests`, `leave_approval_logs`, `salary_components`, `payroll_periods`, `payroll_records`, `employee_leave_policies`, `leave_balance_ledger`, `employee_schedules`, `overtime_requests`, `attendance_correction_requests`, `employee_assignments`, `reporting_lines` (14 tabel) | RLS `can_access_company(company_id)` + ESS ownership / same-company manager delegation / active-company operational permission + trigger `sync_company_id_from_employee` + trigger anti-dual-execution (`F02`, `F04`, `F05`, `F08`, `F10`) |
| **Tabel Anak Tanpa `company_id` Langsung (8)** | `leave_policy_eligibilities`, `leave_balance_allocations`, `leave_balance_allocation_reversals`, `shift_template_slots`, `schedule_change_logs`, `overtime_approval_logs`, `attendance_correction_logs`, `approval_workflow_steps` | RLS `EXISTS` join ke tabel induk dengan `company_id = current_active_company_id()` dan `can_access_company` (`F02`, `F10`) |
| **ETL & Analitik (2)** | `attendance_daily_facts`, `etl_runs` | RLS `company_id = current_active_company_id()` + RPC `refresh_attendance_facts`, `import_employee_rows`, `get_hr_analytics`, `get_workforce_analytics`, `get_hr_report` terisolasi per perusahaan aktif (`F02`, `F03`) |
| **RBAC & Approval (7)** | `roles`, `permissions`, `role_permissions` (katalog global read-only), `user_role_assignments`, `permission_delegations`, `rbac_audit_logs`, `approval_workflows`, `approval_instances`, `approval_step_decisions` (9 tabel termasuk katalog) | Trigger `enforce_same_company_rbac_records` + RLS aktif-company + `can_profile_act_on_approval_step` + `process_approval_action` + anti-dual-execution (`F05`, `F07`, `F10`) |
| **Private Storage Buckets (4)** | `employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence` | Kebijakan `storage.objects` mensyaratkan kepemilikan path ESS atau `company_id = current_active_company_id() AND can_access_company(company_id)` + pemisahan PII Finance (`F02`, `F10`) |
