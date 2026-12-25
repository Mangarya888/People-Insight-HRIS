# G15-B.4 — Employee Lifecycle Report (Onboarding, EXP-2 & EXP-3)

- **Milestone:** G15-B.4 (Batch 1 & Batch 4)
- **Lingkungan:** Lokal terisolasi (`GRP-E2E`, `PI-HQ`, `PI-SG`, persona sintetis `P0–P9`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.
- **Migrasi:** [0030_g15b4_core_hr_lifecycle_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0030_g15b4_core_hr_lifecycle_hardening.sql)

## 1. Onboarding & State Machine Undangan (`EXP-3`)

- **Tabel:** `public.employee_invitations` (RLS aktif, `company_id`, composite FK `fk_invitations_emp_company`).
- **Status valid:** `created | sent | failed | expired | linked | superseded`.
- **Constraint keamanan:**
  - Partial unique `uq_invitations_one_active_per_emp` (`company_id, employee_id` WHERE `status IN ('created','sent')`).
  - Partial unique `uq_invitations_linked_profile` (`linked_profile_id IS NOT NULL`).
  - Hash token SHA-256 (`extensions.digest` + `extensions.gen_random_bytes(32)`), bukan plaintext token.
- **RPC:** `public.manage_employee_invitation(p_action, p_company_id, p_employee_id, ...)`:
  - `create` → menolak bila `profile_id` sudah tertaut (`DUPLICATE_PROFILE_LINK`).
  - `send` → transisi `created → sent`.
  - `resend` → menandai undangan aktif lama menjadi `superseded` dan menerbitkan versi baru secara atomik dengan `superseded_by_id`.
  - `fail` / `expire` → hanya berlaku dari `created`/`sent`.
  - `link` → memverifikasi status `sent`, belum kedaluwarsa, serta menolak tautan profil ganda.

## 2. Mutasi Massal Atomik & Anti-Siklus Atasan (`EXP-2`)

- **Tabel:** `public.employee_transfer_batches` (`UNIQUE (company_id, idempotency_key)`) dan `public.employee_transfer_batch_items` (composite FK ke batch & karyawan).
- **Helper deteksi siklus:** `public.detect_manager_hierarchy_cycle(p_company_id, p_overrides)` memakai **`WITH RECURSIVE`** CTE untuk menelusuri graf atasan efektif (maks depth `50`).
- **RPC 2-tahap:**
  - `public.preview_bulk_employee_transfer(...)`: validasi karyawan aktif, isolasi lintas perusahaan (`department`, `branch`, `job_position`, `job_grade`, `manager`), self-cycle, dan siklus hierarki melingkar (`MANAGER_HIERARCHY_CYCLE`).
  - `public.commit_bulk_employee_transfer(...)`: commit selektif (`p_selected_employee_ids`) atomik dengan replay `idempotency_key` mengembalikan `replayed: true` (**0 duplikat**).

## 3. Offboarding Bertanggal Efektif (`EXP-3`)

- **Tabel:** `public.employee_offboardings` (RLS aktif, `company_id`, composite FK).
- **RPC:** `public.offboard_employee_effective(p_company_id, p_employee_id, p_effective_date, p_reason)`:
  - Mengubah `employees.status = 'inactive'` dan mengisi `end_date = p_effective_date`.
  - Menutup `employee_contracts` (`terminated`), `employee_assignments` (`is_active = false`), dan `reporting_lines` (`is_active = false`).
  - Mencabut akses operasional (`user_company_memberships`, `user_role_assignments`) pada perusahaan terkait saja dan meng-expire undangan aktif.
  - **Preservasi riwayat:** tidak menghapus baris attendance, payroll, approval, maupun `employee_documents`.

## 4. Bukti Verifikasi

| Sumber | Uji | Status | Bukti Aktual |
|---|---|---|---|
| SQL Acceptance (`0030`) | `T09_BULK_CYCLE_DETECTED` | **PASS** | `MANAGER_HIERARCHY_CYCLE` terdeteksi pada siklus 2-node (`emp1 → emp2 → emp1`). |
| SQL Acceptance (`0030`) | `T10_BULK_CROSS_CO_DETECTED` | **PASS** | `CROSS_COMPANY_DEPT` ditolak pada `preview`. |
| SQL Acceptance (`0030`) | `T11_BULK_COMMIT_IDEMPOTENT` | **PASS** | `replayed=true`, `batch_count=1`. |
| SQL Acceptance (`0030`) | `T12_INVITATION_RESEND_SUPERSEDES` | **PASS** | Versi naik ke `v2`, undangan lama `status='superseded'` + `superseded_by_id` terisi. |
| SQL Acceptance (`0030`) | `T13_INVITATION_DUP_PROFILE_BLOCKED` | **PASS** | `DUPLICATE_PROFILE_LINK` ditolak. |
| SQL Acceptance (`0030`) | `T14_OFFBOARD_PRESERVES_HISTORY` | **PASS** | `status=inactive`, `revoked_memberships_count=1`, `closed_contracts_count=1`, `docs_before === docs_after`. |
| Authenticated API (`ANON_KEY` + JWT) | `SEC-04/06/07/08/12` | **PASS** | `P1` ditolak di `PI-SG`, `P4` ditolak `transfer`/`offboard`/`invitation`, `P9` ditolak saat manipulasi `employee_id` lintas perusahaan. |
| Browser E2E (Batch 4) | `J1_ONBOARDING`, `J6_EMPLOYEE_TRANSFER`, `J9_EMPLOYEE_OFFBOARDING` | **PASS** | `emp=PI-B4-E2E` (`inv_status=sent`, `doc=private_pdf`), transfer `applied=1` + `replay=true`, offboarding `status=inactive` (`docs_preserved=1`). |
