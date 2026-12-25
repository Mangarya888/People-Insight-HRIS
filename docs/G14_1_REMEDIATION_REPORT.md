# G14.1 — Verified Security Remediation Report

> **Tanggal:** 20 Desember 2026  
> **Migrasi Aditif:** [0017_g14_1_tenant_isolation_hardening.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0017_g14_1_tenant_isolation_hardening.sql)  
> **Prinsip Non-Destruktif:** Migrasi `0001`–`0016` **tidak diubah**; seluruh perbaikan database diterapkan secara aditif di `0017` dengan menjaga kompatibilitas G1–G14 dan histori payroll final.

---

## Pemetaan Remediasi 14 Temuan (`G14.1-F01` s.d. `G14.1-F14`)

### P0 — Critical Tenant Isolation Fixes

1. **`G14.1-F01` — Legacy Admin Tenant Isolation (`0017` Bagian 1):**
   - Menambahkan helper internal `is_explicit_global_super_admin(uuid)` dan `resolve_scope_company_id(text, uuid)` (dicabut `EXECUTE`-nya dari `PUBLIC`/`anon`/`authenticated`).
   - Memperbarui `profile_has_direct_permission`, `profile_has_operational_direct_permission`, `actor_max_rbac_rank`, dan `has_any_operational_permission`: legacy admin tanpa baris eksplisit di `user_role_assignments` **selalu mengembalikan `false`** untuk scope `'global'` dan setiap perusahaan selain default `PI-HQ` (`00000000-0000-4000-8000-000000000010`), dengan batas rank `80` (`company_admin`).
   - Memperbarui `current_active_company_id()` agar tetap fail-closed ke keanggotaan aktif pengguna (dengan fallback deterministik bagi `super_admin` eksplisit jika perusahaan aktif dinonaktifkan).

2. **`G14.1-F02` — Missing Company-Scoped RLS Policies (`0017` Bagian 4):**
   - Memperbarui **51 kebijakan RLS & Storage** mencakup seluruh tabel bisnis, master organisasi, kebijakan cuti/shift/lembur, tabel anak (`leave_policy_eligibilities`, `leave_balance_allocations`, `leave_balance_allocation_reversals`, `shift_template_slots`, `schedule_change_logs`, `overtime_approval_logs`, `attendance_correction_logs`, `approval_workflow_steps`), ETL (`attendance_daily_facts`, `etl_runs`), RBAC (`user_role_assignments`, `permission_delegations`, `rbac_audit_logs`), Approval (`approval_workflows`, `approval_instances`, `approval_step_decisions`), serta 4 bucket private Storage.

3. **`G14.1-F03` — Cross-Company Payroll, Analytics, Reports, ETL, Org Tree & Leave Batch (`0017` Bagian 7):**
   - Mengisolasi ke `v_company_id := public.current_active_company_id()` dengan kunci transaksi/advisory lock per perusahaan serta validasi anti-parameter-tampering (`CROSS_COMPANY_FORBIDDEN` untuk `p_department_id`/`p_policy_id`/`p_leave_type_id` lintas perusahaan) pada:
     - `generate_payroll(date)` & `finalize_payroll(uuid)` (lock `payroll:<company_id>:<period_start>`).
     - `refresh_attendance_facts(date, date)` (lock `etl:attendance_facts:<company_id>`, hanya hapus & tulis fakta perusahaan aktif).
     - `import_employee_rows(jsonb)` (lookup departemen & keunikan kode karyawan terbatas pada `v_company_id`).
     - `get_hr_report(text, date, date, uuid)`, `get_hr_analytics(date, date, uuid)`, dan `get_workforce_analytics(date, date, uuid)`.
     - `admin_get_organization_tree(boolean)`.
     - `admin_run_leave_accrual(date, uuid)`, `admin_run_leave_carry_forward(integer, integer, uuid)`, dan `admin_expire_leave_balances(date)`.

4. **`G14.1-F04` — Incorrect `company_id` on Operational `INSERT` & Company-Scoped Geofence (`0017` Bagian 2):**
   - Menambahkan trigger deterministik `sync_company_id_from_employee()` pada 13 tabel milik karyawan (`employee_documents`, `attendances`, `leave_requests`, `salary_components`, `payroll_records`, `attendance_daily_facts`, `employee_leave_policies`, `leave_balance_ledger`, `employee_schedules`, `overtime_requests`, `attendance_correction_requests`, `employee_assignments`, `reporting_lines`) sehingga `INSERT` yang tidak menyertakan `company_id` otomatis menyalin `employees.company_id` dan menolak ketidakcocokan lintas perusahaan (`CROSS_COMPANY_FORBIDDEN`).
   - Menambahkan trigger `sync_company_id_from_active_context()` pada 13 tabel master perusahaan, `sync_leave_log_company_id()` pada `leave_approval_logs`, dan `sync_employee_company_on_insert()` pada `employees`.
   - Memperbarui `record_check_in`, `record_check_out`, dan `admin_set_office` agar selalu memuat dan menulis `office_locations` milik `v_emp.company_id` / `current_active_company_id()`.

5. **`G14.1-F05` — G13D Approval Engine Tenant Isolation & Anti-Dual-Execution (`0017` Bagian 8):**
   - Memperluas constraint `approval_workflows_scope_type_check` agar mendukung `'company'`.
   - Memperbarui `can_profile_act_on_approval_step`, `admin_upsert_approval_workflow`, `admin_list_approval_workflows`, `submit_approval_instance`, `process_approval_action`, `get_my_approval_inbox`, `get_approval_monitoring`, `get_approval_instance_history`, dan `admin_escalate_overdue_approvals` untuk menegakkan `can_access_company` dan isolasi `current_active_company_id()`.
   - Menambahkan trigger `sync_approval_instance_company_id` & `sync_approval_decision_company_id`.
   - Menambahkan trigger `prevent_legacy_dual_approval_execution()` pada `leave_requests`, `overtime_requests`, dan `attendance_correction_requests` (`BEFORE UPDATE OF status, approval_stage`) yang menolak perubahan status/tahap jalur legacy (`USE_APPROVAL_ENGINE`) apabila `OLD.approval_instance_id IS NOT NULL` kecuali berasal dari konteks transaksi terkontrol `process_approval_action`.

6. **`G14.1-F06` — Cross-Group Authorization Bypass (`0017` Bagian 5):**
   - Memperbarui `admin_upsert_company_group`: pembuatan grup baru (`p_id IS NULL`) hanya diizinkan bagi `is_explicit_global_super_admin`, sedangkan pembaruan grup eksisting (`p_id IS NOT NULL`) mensyaratkan `is_explicit_global_super_admin` atau keanggotaan `group_admin` aktif **pada perusahaan milik grup `p_id` tersebut**.

---

### P1 — High Multi-Tenant Integrity & Privilege Fixes

7. **`G14.1-F07` — Cross-Company RBAC & Delegation Hardening (`0017` Bagian 6):**
   - Menambahkan trigger `enforce_same_company_rbac_records()` pada `user_role_assignments` dan `permission_delegations` yang memverifikasi keanggotaan aktif pada perusahaan scope yang sama (serta membatasi scope `'global'` hanya untuk `super_admin` global).
   - Memperbarui `can_act_as_assigned_manager` dengan verifikasi kesamaan `company_id` antara aktor, pemohon, manajer tertunjuk, dan delegasi.
   - Mengisolasi `admin_list_rbac_overview` ke `current_active_company_id()`.

8. **`G14.1-F08` — Cross-Company Foreign Key Integrity Triggers (`0017` Bagian 3):**
   - Menambahkan trigger `enforce_same_company_department_links()`, `enforce_same_company_org_master_links()`, dan `enforce_same_company_operational_links()` pada 10 tabel relasional (`departments`, `business_units`, `branches`, `job_positions`, `employee_assignments`, `reporting_lines`, `employee_schedules`, `employee_leave_policies`, `salary_components` via trigger employee, `payroll_records`) untuk melempar `CROSS_COMPANY_FORBIDDEN`.

9. **`G14.1-F09` — Group Dashboard Payroll Leakage & Forged `p_group_id` (`0017` Bagian 5 + Frontend):**
   - Memperbarui `get_group_dashboard(p_group_id, p_company_id)`: menolak `p_group_id` di luar otorisasi dengan `FORBIDDEN`, memasker `finalized_payroll_net` menjadi `NULL` bagi peran tanpa `payroll.view`/`payroll.approve` pada perusahaan terkait, dan hanya mengagregasi `payroll_by_currency` dari perusahaan di mana pemanggil memiliki izin payroll.
   - Memperbarui [domain.ts](file:///c:/Users/angga/Downloads/PeopleInsight/src/types/domain.ts) (`finalized_payroll_net: number | null`) dan [AdminGroupDashboardPage.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/companies/AdminGroupDashboardPage.tsx) untuk menampilkan label `Terkunci` ketika nilai `null`.

10. **`G14.1-F10` — Active-Company Isolation in Operational RLS (`0017` Bagian 4):**
    - Seluruh jalur baca operasional pada kebijakan RLS & 4 bucket Storage mensyaratkan `company_id = public.current_active_company_id() AND public.can_access_company(company_id)` agar pengguna multi-company tidak pernah melihat data lintas tenant yang tercampur; jalur ESS (`employee_id = current_employee_id()`) tetap berfungsi dengan syarat `can_access_company(company_id)`.
    - Memperbaiki kebijakan `ecm_select_own_or_hr` pada `employee_company_memberships` dengan pemeriksaan `can_access_company(company_id)` dan `current_active_company_id()`.

11. **`G14.1-F11` — Company Deactivation & Reactivation (`0017` Bagian 5 + Frontend):**
    - Melindungi perusahaan default `PI-HQ` (`is_default = true`) agar tidak dapat dinonaktifkan (`VALIDATION_FAILED`).
    - Menghapus `profiles.active_company_id = NULL` secara langsung bagi seluruh profil yang sedang aktif di perusahaan yang dinonaktifkan.
    - Mengizinkan `is_explicit_global_super_admin` dan `group_admin` grup terkait untuk mengaktifkan kembali perusahaan yang nonaktif tanpa terblokir oleh `can_access_company(p_id)`.
    - Memperbarui [AuthContext.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/auth/AuthContext.tsx) agar kegagalan `switchCompany` langsung memuat ulang daftar perusahaan terotorisasi.

---

### P2 — Medium Frontend Alignment Fixes

12. **`G14.1-F12` — Active-Company-Aware Frontend Permission Evaluation:**
    - Memperbarui [usePermission.ts](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/rbac/usePermission.ts), [ProtectedRoute.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/auth/ProtectedRoute.tsx), dan [AppShell.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/app/layouts/AppShell.tsx) agar grant dengan `scope_type === 'company'` dievaluasi terhadap `activeCompanyId` aktif. Peran `company_admin` Company A tidak lagi membuka route atau menu operasional saat beralih ke Company B sebagai `member`.

13. **`G14.1-F13` — Company & Group Management UI Authorization Alignment:**
    - Memperbarui [AdminCompaniesPage.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/companies/AdminCompaniesPage.tsx) agar memisahkan secara eksplisit `canCreateGroup` (`access_control.manage` pada `scopeType: 'global'`), `canCreateCompany` (`canCreateGroup || currentCompany?.membership_role === 'group_admin'`), dan `canManageCompany` (pengaturan & keanggotaan perusahaan aktif), serta menyembunyikan opsi `group_admin` dari dropdown keanggotaan bagi non-Super-Admin global.

14. **`G14.1-F14` — Legacy Admin Permission Payload Alignment (`0017` Bagian 1 + Frontend):**
    - Memperbarui `get_my_permissions()` di `0017` agar legacy admin fallback mengembalikan `max_rank: 80`, `scope_type: 'company'`, dan `scope_id: '00000000-0000-4000-8000-000000000010'`.
    - Menyelaraskan `evaluateUiPermission` & `hasOperationalConsoleAccess` di [usePermission.ts](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/rbac/usePermission.ts) agar legacy admin fallback tidak pernah lolos pada scope `'global'` maupun Company B.
