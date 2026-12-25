# PeopleInsight — Entity-Relationship Diagram (Final MVP)

> **Status:** HRIS 2.0 Task 01 (Migrations `0001` s.d. `0006`)  
> **Acuan:** `docs/PRD_PeopleInsight.md` §6 (13 tabel aplikasi + 3 bucket privat `storage.objects`).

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
| `0008_g8_shifts_scheduling.sql` | `workforce_policies`, `shifts`, `shift_templates`, `shift_template_slots`, `employee_schedules`, `schedule_change_logs` | Kebijakan jam kerja perusahaan, master shift reguler/overnight/fleksibel + istirahat berbayar/tidak, template rotasi 7/14/28 hari, jadwal per `(employee_id, work_date)` anti-overlap & terkunci terhadap payroll final, log perubahan append-only, serta ekstensi check-in/out overnight. |
| `0009_g8_overtime.sql` | `overtime_policies`, `overtime_requests`, `overtime_approval_logs` | Kebijakan tarif lembur integer IDR, alur 2-tahap Manager → HR + verifikasi absensi aktual, cegah overlap (`tstzrange &&`), integrasi `overtime_auto` vs `overtime_manual_adjustment` pada `payroll_records` tanpa mengubah historis final. |
| `0010_g8_attendance_corrections.sql` | `attendance_correction_requests`, `attendance_correction_logs` (+ bucket `correction-evidence`) | Pengajuan lupa check-in/out & koreksi jam 2-tahap Manager → HR, cegah duplikat pending per hari (`uq_att_corr_pending_emp_date`), audit log sebelum/sesudah append-only, proteksi periode payroll final & cuti/libur. |
| `0011_g8_workforce_analytics.sql` | Ekstensi `attendance_daily_facts` + RPC `get_workforce_analytics` & `get_my_workforce_summary` | Konsolidasi analitik kehadiran, cakupan shift, lembur disetujui, koreksi absensi, dan jam aktual vs terjadwal berbasis DB nyata (WITA); isolasi admin vs ringkasan pribadi karyawan. |
| `0012_g13b_organization_structure.sql` | `business_units`, `branches`, `job_grades`, `job_positions`, `employee_assignments`, `reporting_lines` (+ ekstensi nullable `departments` & `employees`) | Fondasi struktur organisasi hierarkis, penugasan `primary`/`secondary`/`acting` dengan exclusion constraint `btree_gist`, garis pelaporan `solid`/`dotted` anti-siklus (`employee_hierarchy`), sinkronisasi kolom legacy `employees`, serta RLS admin-only pada mutasi & riwayat lintas-karyawan. |
| `0013_g13c_advanced_rbac.sql` | `roles`, `permissions`, `role_permissions`, `user_role_assignments`, `permission_delegations`, `rbac_audit_logs` | Role berperingkat, katalog 24 permission modular, otorisasi berbasis scope (`global`/`business_unit`/`department`/`branch` + `company` cadangan), delegasi sementara non-transitif, fallback kompatibel legacy admin, serta log audit append-only. |
| `0014_g13c_operational_enforcement.sql` | Penegakan RBAC operasional lintas modul 1–8 (`permissions` + `attendance.approve`, RPC operasional, RLS & Storage privat) | Helper `has_operational_permission` & `has_employee_permission` (mengecualikan `employee_self` dari akses lintas-karyawan), jembatan delegasi manajer `can_act_as_assigned_manager` sadar kedaluwarsa/pencabutan, pemisahan tugas payroll (`payroll.manage` vs `payroll.approve`), serta isolasi penuh PII/dokumen/foto/bukti medis dari `finance_approver`. |
| `0015_g13d_enterprise_approval_engine.sql` | `approval_workflows`, `approval_workflow_steps`, `approval_instances`, `approval_step_decisions` (+ `approval_instance_id` nullable pada 4 tabel operasional) | Mesin persetujuan enterprise berversi immutable, routing sekuensial & paralel (`all`/`any`), 6 tipe approver (`solid_manager`/`department_head`/`hr`/`finance`/`specific_role`/`specific_employee`), snapshot saat submit, log keputusan append-only, eskalasi SLA terkontrol, anti-self-approval, dan kompatibilitas penuh request legacy. |
| `0016_g14_multi_company_management.sql` | `company_groups`, `companies`, `company_configs`, `user_company_memberships`, `employee_company_memberships` (+ `company_id` pada 35 tabel bisnis/org/RBAC/approval) | Multi-company berbasis shared database dengan isolasi tenant ketat (`can_access_company`), aktivasi scope RBAC `'company'`, backfill deterministik ke `PI-HQ`, trigger anti-FK lintas perusahaan, pencegahan bypass legacy admin, dan konsolidasi Group Dashboard terpisah per mata uang. *(Verifikasi Live G9.3B: `0001`–`0016` lulus 100% di PG `17.12.0.009` setelah perbaikan `DEF-G9.3-01`.)* |
| `0017_g14_1_tenant_isolation_hardening.sql` | *(Aditif tanpa tabel baru — 47 fungsi `SECURITY DEFINER`, 51 kebijakan RLS/Storage, 20 trigger eksplisit + 26 trigger dinamis)* | Remediasi audit keamanan multi-tenant G14.1 (`F01`–`F14`): pembatasan legacy admin fallback hanya ke `PI-HQ` (rank 80), isolasi aktif-company pada seluruh tabel & Storage, company-scoped Payroll/ETL/Analytics/Reports/Org Tree/Leave Batch, trigger `company_id` & FK lintas perusahaan pada 10 tabel, isolasi G13D Approval Engine + anti-dual-execution (`USE_APPROVAL_ENGINE`), pencegahan bypass lintas grup, masking payroll non-payroll pada Group Dashboard, serta dukungan reaktivasi perusahaan nonaktif. |
| `0018_g9_3d_runtime_trigger_and_company_scope_fixes.sql` | *(Aditif — 10 fungsi trigger per tabel + pembaruan 13 RPC master data)* | Memecah trigger multi-tabel `0017` menjadi fungsi khusus per tabel (`DEF-G9.3-05`) dan mengalihkan otorisasi 13 RPC master data `0014` ke scope `('company', current_active_company_id())` + validasi `UPDATE` lintas perusahaan (`DEF-G9.3-06`). |
| `0019_g9_3e_rls_tenant_and_sql_runtime_fixes.sql` – `0021_g9_3e_schedule_log_column_fix.sql` | *(Aditif — helper `is_current_user_super_admin()`, 2 trigger membership sync, perbaikan 3 RPC)* | Memperkenalkan helper anti-oracle self-only `is_current_user_super_admin()` (hanya `authenticated`, `anon` dicabut) untuk 6 policy RLS (`DEF-G9.3-08`), mekanisme fail-closed membership sync berbasis `employees` & `profiles.role='admin'` tanpa membocorkan membership `PI-HQ` ke akun `employee` Company B (`DEF-G9.3-09`), serta perbaikan runtime SQL PG 17 pada `get_my_leave_balances`, `internal_upsert_employee_schedule`, dan `get_workforce_analytics` (`DEF-G9.3-10`–`12`). |
| `0022_g9_3e_salary_rls_and_trigger_order_fix.sql` | *(Aditif — 1 policy RLS + 6 penamaan ulang trigger `trg_01_*_sync_company`)* | Mengembalikan ketatnya policy `salary_components_admin_select` hanya untuk `payroll.manage` agar Finance tidak dapat membaca master gaji (`DEF-G9.3-13`), serta menjamin urutan eksekusi `BEFORE INSERT` sinkronisasi `company_id` sebelum validasi lintas perusahaan pada 6 tabel (`DEF-G9.3-14`). |
| `0023_g9_3f_company_scoped_payroll_guards_and_locks.sql` | *(Aditif — pembaruan 7 fungsi RPC)* | Menambahkan filter `company_id` tervalidasi pada pengecekan `payroll_periods (status = 'finalized')` di 6 RPC operasional (`DEF-G9.3-15`) dan menyeragamkan kunci advisory kanonik `payroll:<company_id>:<month_start>` pada 4 RPC operasional + `admin_set_salary_component` dengan urutan kunci asiklik anti-deadlock (`DEF-G9.3-16`). *(Verifikasi Live G9.3F: `23/23` migrasi, `18/18` SQL acceptance, `9/9` blok `authenticated` RLS, dan `5/5` konkurensi 2-sesi + `pg_locks` lulus 100% di PostgreSQL `17.12.0.009` lokal.)* |

---
## Migrasi 0024 (G9.3H Package B)
- Unik per perusahaan: `leave_types(company_id, lower(code))` + `UNIQUE(company_id, code)` + `UNIQUE(company_id, id)`; `leave_policies(company_id, lower(policy_code), version)`; `workforce_policies`/`overtime_policies` `(company_id, lower(code))`; `shifts`/`shift_templates`/`business_units`/`branches`/`job_grades`/`job_positions` `(company_id, upper(code))`.
- `office_locations UNIQUE(company_id, id)`.
- FK komposit: `attendances(company_id, office_id)`, `leave_requests(company_id, leave_type_id)`, `leave_requests(company_id, leave_type)`, `attendance_daily_facts(company_id, leave_type)`. FK global lama berbasis `leave_types(code)` dihapus.
- Trigger: `trg_01_attendances_sync_company`, `trg_02_attendances_same_company`, `trg_01_leave_requests_sync_company`, `trg_02_leave_requests_sync_type`, `trg_03_leave_requests_same_company`.


---
## Pembaruan Skema G15-B.2 — Enterprise Analytics, ETL Monitoring & Export Audit Trail (`0028`)
- **Tabel Baru (`public.report_export_logs`, tabel ke-53 dengan RLS aktif):**
  - Kolom: `id (PK)`, `company_id (FK -> companies.id)`, `actor_user_id (FK -> profiles.id)`, `report_type (text)`, `export_format (CHECK IN ('preview','csv','xlsx','pdf'))`, `filters_json (jsonb)`, `row_count (integer >= 0)`, `status (CHECK IN ('success','failed'))`, `error_message (text)`, `created_at (timestamptz)`.
  - RLS: `report_export_logs_select_company` (`can_access_company(company_id)` + `company_id = current_active_company_id()` + `has_permission('reports.export' | 'reports.view', ...)`). Direct `INSERT/UPDATE/DELETE` dicabut (`REVOKE ALL`) dari `authenticated`; seluruh penulisan melalui RPC `public.log_report_export(...)`.
  - Immutability Trigger: `trg_report_export_logs_immutable` (`BEFORE UPDATE OR DELETE`, fungsi `public.prevent_report_export_log_mutation()` melempar `AUDIT_LOG_IMMUTABLE`).
- **Kolom Aditif pada `public.etl_runs`:**
  - `execution_mode (text NOT NULL DEFAULT 'full' CHECK IN ('full','incremental','retry'))`, `duration_ms (integer)`, `retry_of_run_id (uuid FK -> etl_runs.id ON DELETE SET NULL)`, `error_details (text)`.
- **6 Indeks Komposit Performa (`0028`):**
  - `idx_facts_company_date_dept`, `idx_attendances_company_date`, `idx_leave_requests_company_status_dates`, `idx_overtime_requests_company_status_date`, `idx_payroll_records_company_period_dept`, `idx_etl_runs_company_started`.
- **RPC Baru / Diperluas (`SECURITY DEFINER`, `search_path = ''`, total `152/152`):**
  - `refresh_attendance_facts_v2`, `refresh_attendance_facts` (wrapper), `admin_record_etl_failure`, `get_hr_analytics` (6 domain Scope A + multi-source freshness), `get_workforce_analytics` (1 `MATERIALIZED` CTE + cutoff parity + `currency`), `get_group_dashboard_v2` (+ 2-arg wrapper, hari kerja cuti aktual & dept-manager scope isolation), `get_hr_report` (11 laporan dengan RBAC granular), `log_report_export`.


## G15-B.3 — Tambahan Skema (Migrasi `0029`)
- **Tabel baru `#54`: `public.notifications`** — RLS ketat `notifications_select_own`, `dedupe_key UNIQUE`, `REVOKE INSERT/UPDATE/DELETE` dari `authenticated`. RPC: `get_my_notifications`, `mark_notification_read`, `mark_all_notifications_read`.
- **Kolom aditif pada `public.approval_step_decisions`:** `previous_status`, `new_status`.
- **Constraint diperluas:** `rbac_audit_logs_action_check` menambahkan `'delegation_updated'`.
- **4 Composite Indexes:** `idx_approval_instances_co_status_due`, `idx_approval_step_decisions_inst_step_created`, `idx_permission_delegations_delegate_co_active`, `idx_notifications_recipient_co_read_created`.
- **RPC baru/diperbarui:** `update_permission_delegation`, `get_approval_monitoring_v2` (+ wrapper 3-arg), `get_my_approval_history`.


---
## Addendum G15-B.4 — 10 Tabel Baru (Migrasi `0030` & `0031`, 2026-12-25)

Total tabel `public` meningkat dari **`54` → `64`** (seluruhnya **`64/64` RLS aktif**, memiliki `company_id`, dan composite FK bila berelasi ke entitas anak perusahaan).

### Dari `0030_g15b4_core_hr_lifecycle_hardening.sql` (6 tabel baru + kolom `employees.person_id`)
1. `public.persons` — Entitas individu kanonik lintas kontrak (`group_id`, `company_id`, `person_code`, `full_name`, `profile_id`).
2. `public.employee_contracts` — Kontrak bertanggal efektif `[valid_from, valid_to)` dengan GiST exclusion `ex_emp_contracts_no_overlap`, composite FK `(employee_id, company_id)`, `is_rehire`, dan `replaces_contract_id`.
3. `public.employee_transfer_batches` — Header batch mutasi massal 2-tahap dengan `UNIQUE (company_id, idempotency_key)`.
4. `public.employee_transfer_batch_items` — Baris item mutasi karyawan (composite FK ke batch & karyawan).
5. `public.employee_invitations` — State machine undangan (`created | sent | failed | expired | linked | superseded`), hash token SHA-256, partial unique 1 aktif/karyawan & unique `linked_profile_id`.
6. `public.employee_offboardings` — Catatan eksekusi offboarding bertanggal efektif (`revoked_memberships_count`, `revoked_roles_count`, `closed_contracts_count`) tanpa menghapus histori.

### Dari `0031_g15b4_attendance_shift_reconciliation_hardening.sql` (4 tabel baru + kolom `attendances.early_leave_minutes`, `attendances.overtime_minutes`)
7. `public.employee_schedule_revisions` — Riwayat revisi jadwal berversi (`draft | published | superseded`), anti-draft ganda (`uq_sched_rev_one_draft`), composite FK ke `employee_schedules` & `employees`.
8. `public.attendance_reconciliation_batches` — Log batch rekonsiliasi idempoten dengan `CHECK (total_rows = accepted_rows + duplicate_rows + rejected_rows)`.
9. `public.attendance_locked_periods` — Snapshot periode absensi terkunci (GiST anti-overlap + `snapshot_hash` SHA-256).
10. `public.post_lock_adjustment_queue` — Antrean penyesuaian pasca-kunci terpisah agar periode terkunci & payroll finalized tetap immutable.


---

## Ekstensi Skema G15-B.5 — Payroll Expansion & Multi-Country Statutory (`0032` & `0033`)

Total tabel `public` ber-RLS meningkat dari **64 → 73** (+9 tabel aditif, seluruhnya memiliki `company_id` atau scope global/company + composite FK + RLS aktif):

| Tabel Baru | Migrasi | Kunci & Relasi Utama | Fungsi Bisnis |
|---|---|---|---|
| `employee_tax_profiles` | `0032` | `UNIQUE(employee_id)`, composite FK `(employee_id, company_id) → employees(id, company_id)` | Profil pajak & statutory sintetis per karyawan (`country_code` `'ID'|'SG'`, `ptkp_status`, `tax_method` `'gross'|'gross_up'`, flag BPJS, `jkk_risk_rate`, `sg_residency_status`). |
| `statutory_rule_sets` | `0032` | `company_id` nullable (global default / company override), `UNIQUE(COALESCE(company_id,0), country_code, upper(rule_code), effective_from)` | Kumpulan tarif & plafon bertanggal efektif dalam `config jsonb` (`BPJS_ID_2024`, `CPF_SG_SIM_2025`, `is_simulation = true`). |
| `pph21_ter_brackets` | `0032` | `ter_category IN ('A','B','C')`, `min_gross`, `max_gross`, `rate_pct`, `effective_from` | 125 tier bracket tarif PPh 21 TER PP 58/2023 berbasis data (TER A/B/C). |
| `payroll_statutory_breakdowns` | `0032` | `UNIQUE(payroll_record_id)`, composite FK ke `payroll_records`, `payroll_periods`, `employees`, `attendance_locked_periods`; trigger `trg_psb_immutable_final` | Rincian 1-ke-1 prorata kontrak, tautan locked attendance & antrean pasca-kunci, PPh 21 TER, BPJS Kes/TK (`ID`), dan SG CPF Sim (`SG`), immutable setelah periode final. |
| `payroll_offcycle_runs` | `0033` | `UNIQUE(id, company_id)`, `UNIQUE(company_id, idempotency_key)`, trigger `trg_offcycle_runs_immutable_final` | Header run payroll di luar siklus bulanan (`run_type IN ('thr','bonus','final_settlement')`, `status IN ('draft','finalized')`). |
| `payroll_offcycle_items` | `0033` | `UNIQUE(run_id, employee_id)`, composite FK ke `payroll_offcycle_runs`, `employees`, `employee_offboardings`; trigger immutable saat final | Rincian per karyawan untuk THR (`service_months`, `prorata_ratio`) atau Final Settlement (`severance_amount`, `service_pay_amount`, `unused_leave_payout`, `gross`, `tax`, `net`). |
| `payroll_revision_runs` | `0033` | `UNIQUE(source_period_id, revision_no)`, `UNIQUE(company_id, idempotency_key)`, `CHECK chk_revision_runs_sod (approved_by IS NULL OR approved_by <> requested_by)`, trigger immutable saat final | Run revisi terkontrol append-only pasca-finalisasi (`supplement`/`reversal`/`correction`) dengan penegakan SoD di level tabel & RPC. |
| `payroll_revision_items` | `0033` | `UNIQUE(revision_run_id, employee_id)`, composite FK ke `payroll_revision_runs`, `payroll_records`, `employees`; trigger immutable saat final | Baris delta (`delta_gross`, `delta_deduction`, `delta_net = delta_gross - delta_deduction`) tanpa mengubah snapshot `payroll_records` asal. |
| `payroll_bank_batches` | `0033` | `UNIQUE(company_id, idempotency_key)`, `CHECK (simulation_only = true)`, `CHECK (char_length(payload_sha256) = 64)`, trigger `trg_bank_batches_append_only` | Log append-only ekspor CSV transfer bank sintetis (`regular`/`offcycle`/`revision` berstatus final) lengkap dengan `csv_payload` dan checksum `SHA-256`. |

*Catatan kolom tambahan pada tabel eksisting:* `post_lock_adjustment_queue` (`0031`) ditambah kolom audit `applied_payroll_period_id` (composite FK ke `payroll_periods(id, company_id)`) & `applied_at` untuk konsumsi teraudit saat kalkulasi statutory draft payroll.


---

## Ekstensi Skema G15-B.6 — Enterprise Integration & System Reliability (`0034`)

Total tabel `public` ber-RLS meningkat dari **73 → 78** (+5 tabel aditif, seluruhnya memiliki `company_id`, composite FK, dan RLS aktif tanpa direct write policy):

| Tabel Baru | Migrasi | Kunci & Relasi Utama | Fungsi Bisnis |
|---|---|---|---|
| `integration_webhook_endpoints` | `0034` | `UNIQUE(id, company_id)`, `company_id → companies(id)`, CHECK URL `https://` / `http://127.0.0.1` + blokir SSRF `169.254.169.254`, `secret_sha256` (64-hex), `max_retries BETWEEN 1 AND 10` | Registrasi endpoint webhook per entitas tanpa penyimpanan plaintext secret dan terlindungi dari SSRF metadata. |
| `integration_outbox_events` | `0034` | `UNIQUE(id, company_id)`, `UNIQUE(company_id, idempotency_key)`, `status IN ('pending','processing','delivered','retrying','dead_letter')`, `signature_sha256` (64-hex), indeks `idx_outbox_events_company_status_next` | Antrean transactional outbox idempoten dengan dukungan worker `FOR UPDATE SKIP LOCKED`, retry backoff eksponensial, dan eskalasi dead-letter. |
| `integration_delivery_attempts` | `0034` | Composite FK `(event_id, company_id)` → `integration_outbox_events` & `(endpoint_id, company_id)` → `integration_webhook_endpoints`, trigger `trg_delivery_attempts_append_only` | Log audit append-only immutable untuk setiap percobaan pengiriman webhook (`attempt_no`, `http_status`, `latency_ms`, `outcome`, `error_message`). |
| `integration_api_keys` | `0034` | `company_id → companies(id)`, `key_hash_sha256 UNIQUE` (64-hex), `key_prefix`, `scopes text[]`, `rate_limit_per_min BETWEEN 1 AND 1000`, `status IN ('active','revoked','expired')` | Penyimpanan kredensial API key sintetis (`pi_sim_...`) berbasis hash SHA-256 + prefix saja (0 plaintext), lengkap dengan scope dan pencabutan. |
| `system_reliability_audits` | `0034` | `company_id → companies(id)`, `executed_by → profiles(id)`, `overall_status IN ('healthy','degraded','critical')`, indeks `idx_reliability_audits_company_created` | Snapshot audit reliabilitas periodik berbasis katalog PostgreSQL (`rls_coverage_pct`, `secdef_safe_pct`, `private_buckets_count`, `unvalidated_constraints_count`, `pending_outbox_count`, `dead_letter_count`). |
