# G14.1 — Enterprise Multi-Tenant Security Audit Report

> **Proyek:** PeopleInsight HRIS 2.0 (`https://github.com/Mangarya888/People-Insight-HRIS`)  
> **Tanggal Audit:** 20 Desember 2026  
> **Ruang Lingkup:** Audit menyeluruh isolasi multi-tenant pada seluruh migrasi (`0001`–`0016`), kebijakan RLS & Storage, fungsi `SECURITY DEFINER` / RPC, trigger integritas, serta lapisan frontend (`AuthContext`, `usePermission`, `ProtectedRoute`, `AppShell`, `Company Switcher`, `AdminCompaniesPage`, `AdminGroupDashboardPage`).  
> **Metode:** Inspeksi langsung source code statis (*zero-assumption verification*). Tidak ada eksekusi SQL terhadap database produksi maupun lokal pada fase ini.

---

## 1. Ringkasan Discovery (Phase 1)

| Metrik Terverifikasi | Jumlah | Catatan |
|---|---|---|
| File Source Frontend (`src/`) | 115 | React 19, Vite, strict TypeScript, Tailwind CSS 4 |
| File Migrasi SQL (pra-remediasi) | 16 (`0001`–`0016`) | Total 52 tabel `public.*` |
| Tabel `public.*` dengan `company_id` | 38 | 31 strict `NOT NULL` + 4 nullable + 3 inti (`company_configs`, `user_company_memberships`, `employee_company_memberships`) |
| Tabel `public.*` tanpa `company_id` | 14 | 5 global/katalog (`company_groups`, `companies`, `roles`, `permissions`, `role_permissions`), 1 identitas (`profiles` dengan `active_company_id`), 8 tabel anak (`leave_policy_eligibilities`, `leave_balance_allocations`, `leave_balance_allocation_reversals`, `shift_template_slots`, `schedule_change_logs`, `overtime_approval_logs`, `attendance_correction_logs`, `approval_workflow_steps`) |
| Fungsi / RPC Unik | 143 | Seluruh fungsi sensitif menggunakan `SECURITY DEFINER` + `SET search_path = ''` |
| Kebijakan RLS & Storage | 65 | Termasuk 4 bucket private Storage (`employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`) |
| Trigger Database | 52 | Termasuk mutasi audit log, payroll immutability, dan FK lintas perusahaan |

> **Catatan Verifikasi:** Kebijakan legacy `leave_requests_select_own_or_admin` dari migrasi `0003` telah dipastikan **sudah dihapus (`DROP POLICY`) di migrasi `0006`**, sehingga tidak menjadi temuan cacat.

---

## 2. Ringkasan Temuan Terverifikasi (14 Findings: 6 P0, 5 P1, 3 P2)

| ID | Keparahan | Judul Temuan | Berkas & Objek Utama | Status Pasca-Fase 3 |
|---|---|---|---|---|
| **G14.1-F01** | **P0** | Legacy admin fallback masih mengembalikan `true` untuk scope `'global'` dan Company B | `0013`/`0014`: `profile_has_direct_permission`, `profile_has_operational_direct_permission`, `actor_max_rbac_rank` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F02** | **P0** | 25+ tabel operasional, master, anak, ETL, RBAC & approval belum menerapkan `company_id` pada kebijakan RLS | `0014`/`0015`/`0016`: RLS kebijakan master, operasional, child, RBAC, approval | `REMEDIATED IN CODE (0017)` |
| **G14.1-F03** | **P0** | Payroll, ETL, Analitik, Laporan, Org Tree, dan Batch Cuti berjalan lintas perusahaan | `0014`: `generate_payroll`, `finalize_payroll`, `refresh_attendance_facts`, `import_employee_rows`, `get_hr_report`, `get_hr_analytics`, `get_workforce_analytics`, `admin_get_organization_tree`, `admin_run_leave_*`, `admin_expire_leave_balances` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F04** | **P0** | `INSERT` operasional/ESS tidak mengisi `company_id` (jatuh ke default `PI-HQ`) & absensi memakai lokasi kantor non-tenant | `0003`–`0014`: `record_check_in`, `record_check_out`, `admin_set_office`, serta seluruh `INSERT` RPC operasional | `REMEDIATED IN CODE (0017)` |
| **G14.1-F05** | **P0** | G13D Approval Engine belum terisolasi per perusahaan & mengizinkan eksekusi ganda (jalur legacy + engine) | `0015`: `can_profile_act_on_approval_step`, `submit_approval_instance`, `process_approval_action`, `get_my_approval_inbox`, `get_approval_monitoring`, `get_approval_instance_history`, `admin_escalate_overdue_approvals`, `admin_upsert_approval_workflow`, `admin_list_approval_workflows` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F06** | **P0** | Bypass otorisasi lintas grup pada `admin_upsert_company_group` | `0016`: `admin_upsert_company_group` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F07** | **P1** | Penetapan peran RBAC & delegasi lintas perusahaan tidak dicegah; overview RBAC belum terisolasi perusahaan aktif | `0013`/`0014`: `user_role_assignments`, `permission_delegations`, `can_act_as_assigned_manager`, `admin_list_rbac_overview` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F08** | **P1** | Integritas FK lintas perusahaan baru terpasang di `employees`, belum pada 10 tabel relasional lainnya | `0012`/`0016`: `departments`, `business_units`, `branches`, `job_positions`, `employee_assignments`, `reporting_lines`, `employee_schedules`, `employee_leave_policies`, `salary_components`, `payroll_records` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F09** | **P1** | `get_group_dashboard` membocorkan biaya payroll ke peran non-payroll & tidak menolak `p_group_id` tak terotorisasi | `0016`: `get_group_dashboard`; `AdminGroupDashboardPage.tsx`, `domain.ts` | `REMEDIATED IN CODE (0017 + UI)` |
| **G14.1-F10** | **P1** | Pengguna multi-company melihat campuran data Co A + Co B pada RLS operasional saat berpindah perusahaan | `0014`/`0016`: RLS operasional, Storage buckets, `employee_company_memberships` | `REMEDIATED IN CODE (0017)` |
| **G14.1-F11** | **P1** | Deadlock reaktivasi perusahaan nonaktif, perlindungan default `PI-HQ`, dan pembersihan `active_company_id` saat deaktivasi | `0016`: `admin_upsert_company`; `AuthContext.tsx` | `REMEDIATED IN CODE (0017 + UI)` |
| **G14.1-F12** | **P2** | Evaluasi izin frontend `usePermission.ts` tidak memfilter grant berdasarkan `activeCompanyId` | `usePermission.ts`, `ProtectedRoute.tsx`, `AppShell.tsx` | `REMEDIATED IN CODE (UI)` |
| **G14.1-F13** | **P2** | `AdminCompaniesPage.tsx` menampilkan form Tambah Grup / Tambah Perusahaan & opsi `group_admin` ke admin perusahaan tunggal | `AdminCompaniesPage.tsx` | `REMEDIATED IN CODE (UI)` |
| **G14.1-F14** | **P2** | Payload `get_my_permissions()` untuk legacy admin mengembalikan `scope_type: 'global'` dan rank `100` | `0013`: `get_my_permissions()`; `usePermission.ts` | `REMEDIATED IN CODE (0017 + UI)` |

---

## 3. Matriks 18 Skenario Audit Keamanan G14.1

| # | Skenario Audit | Temuan Terkait | Status Pra-0017 | Status Pasca-0017 (Static/Kode) |
|---|---|---|---|---|
| 1 | Isolasi baca/tulis karyawan Co A vs Co B | F02, F04, F10 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 2 | Check-in/check-out & konfigurasi kantor per perusahaan | F04 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 3 | Company Switcher & isolasi cache/race condition | F10, F12 | PARTIAL | REMEDIATED (Unit test PASS; SQL tertunda) |
| 4 | Resolusi scope RBAC lintas perusahaan (`company`/`dept`/`branch`) | F07, F12 | FAIL | REMEDIATED (Unit test PASS; SQL tertunda) |
| 5 | Batas otorisasi Group Admin (Grup 1 vs Grup 2) | F06 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 6 | Batas delegasi (anti lintas perusahaan, kedaluwarsa, pencabutan) | F07 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 7 | Isolasi Payroll (generate, finalize, slip gaji, mata uang) | F03, F08 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 8 | Isolasi PII Finance Approver (dokumen, foto, master karyawan) | F02, F09 | PARTIAL | REMEDIATED (Verifikasi SQL tertunda) |
| 9 | Group Dashboard: pemisahan mata uang, masking non-payroll, forged `p_group_id` | F09 | FAIL | REMEDIATED (Unit test PASS; SQL tertunda) |
| 10 | G13D Approval Engine: isolasi tenant, inbox, eskalasi, anti-dual-execution | F05 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 11 | Isolasi 4 bucket private Storage lintas perusahaan | F02, F10 | PARTIAL | REMEDIATED (Verifikasi SQL tertunda) |
| 12 | Integritas FK lintas perusahaan pada seluruh tabel relasional | F08 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 13 | Parameter tampering `p_department_id` / `p_policy_id` pada Laporan, Analitik & ETL | F03 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 14 | Perlindungan route & UI action frontend terhadap perpindahan tenant | F12, F13 | FAIL | REMEDIATED (Unit test PASS) |
| 15 | Isolasi active-company pada pengguna multi-perusahaan (dual admin) | F10, F12 | FAIL | REMEDIATED (Unit test PASS; SQL tertunda) |
| 16 | Deaktivasi & reaktivasi perusahaan serta pencabutan membership | F11 | FAIL | REMEDIATED (Verifikasi SQL tertunda) |
| 17 | Isolasi Legacy Admin fallback terhadap Company B & global scope | F01, F14 | FAIL | REMEDIATED (Unit test PASS; SQL tertunda) |
| 18 | Kompatibilitas mundur ESS G1–G8 & legacy admin pada perusahaan default `PI-HQ` | F01, F04, F14 | PARTIAL | REMEDIATED (Unit test PASS; SQL tertunda) |
