# PeopleInsight HRIS 2.0 — Enterprise Implementation Roadmap (G13A)

> **Status:** `G13B–G14 IMPLEMENTED AT SOURCE-CODE LEVEL` — Migrasi `0012`–`0016` selesai di tingkat source code; verifikasi lingkungan lokal G9 & eksekusi SQL live ditangguhkan oleh pemilik (`TOOLS INSTALLED BY OWNER — ENVIRONMENT VERIFICATION AND DATABASE INTEGRATION DEFERRED.`).

---

## Urutan Eksekusi yang Direkomendasikan

1. **Prasyarat Rekomendasi:** Sebelum menerapkan migrasi SQL baru ke produksi, pastikan paket migrasi `0007`–`0011` sudah terintegrasi penuh (jalur **G9**) di environment dev lokal. Namun secara desain modul kode & migrasi lanjutan, rencana dimulai dari `G13B` → `G13C` → `G13D` → **Multi-Company**.
2. **Alasan Urutan `G13B → G13C → G13D → Multi-Company`:**
   - **G13B** membangun struktur organisasi (`business_units`, `branches`, `job_grades`, `job_positions`, `employee_assignments`, `reporting_lines`) yang menjadi **objek scope** bagi RBAC (`G13C`) dan **pencari approver** bagi Approval Matrix (`G13D`).
   - **G13C** membangun `roles`, `permissions`, `user_role_assignments`, dan `permission_delegations` yang dibutuhkan oleh step approver & delegasi pada `G13D`.
   - **G13D** menyatukan alur persetujuan (Manager → HR → Finance) berdasarkan struktur organisasi (`G13B`) dan matriks hak akses/delegasi (`G13C`).
   - **Multi-Company Activation** datang paling akhir karena menuntut relaksasi index global (`office_locations`, `departments.code`, `employees.employee_code`, `payroll_periods.period_start`) serta *backfill* data perusahaan agar seluruh karyawan lama tidak terputus dari datanya.

---

## Fase 1: G13B — Organization Structure & Cross-Department Assignments

- **Tujuan:** Memperkenalkan unit bisnis, cabang, pangkat (`job_grades`), jabatan (`job_positions`), penugasan utama & lintas-departemen (`employee_assignments`), serta garis pelaporan `solid`/`dotted` (`reporting_lines`) dengan sinkronisasi penuh ke `employees.department_id`, `employees.position`, dan `employees.manager_id`.
- **Perubahan Database (`0012_g13b_organization_structure.sql`):**
  - Tabel baru: `business_units`, `branches`, `job_grades`, `job_positions`, `employee_assignments`, `reporting_lines`.
  - Kolom nullable baru pada `departments` (`parent_department_id`, `business_unit_id`, `branch_id`, `head_employee_id`) dan `employees` (`job_grade_id`, `job_position_id`, `home_branch_id`).
  - Backfill aman dari `employees` eksisting menjadi baris awal `employee_assignments` (`primary`) dan `reporting_lines` (`solid`) jika `manager_id` ada.
- **RPC & Service:**
  - `admin_upsert_business_unit`, `admin_upsert_branch`, `admin_upsert_job_grade`, `admin_upsert_job_position`, `admin_upsert_employee_assignment`, `admin_upsert_reporting_line`, `get_organization_tree`.
  - Service baru: `src/features/organization/organizationService.ts`, schema Zod `organizationSchemas.ts`.
- **Perubahan Frontend:**
  - Halaman HR `/admin/organization` (tab: Unit Bisnis & Cabang, Departemen Hierarkis, Jabatan & Grade, Penugasan Karyawan & Bagan Pelaporan).
  - Pembaruan opsional di `EmployeeProfilePage.tsx` & `AdminEmployeesPage.tsx` untuk menampilkan penugasan lintas-departemen dan grade tanpa menghapus field eksisting.
- **Keamanan & Pengujian:**
  - RLS: karyawan hanya membaca master unit/cabang/jabatan non-sensitif; `min_salary_band`/`max_salary_band` hanya untuk admin; siklus pada `reporting_lines` (`solid`) dicegah dengan lock serialisasi yang sama dengan `0006`.
  - Unit tests `tests/unit/g13b-organization.test.tsx` + SQL tests `supabase/tests/g13b_organization_acceptance.sql`.
- **Dependensi & Risiko:** Membutuhkan `btree_gist` (sudah diperkenalkan di `0007`). Risiko utama adalah desinkronisasi antara `employees.manager_id` dan `reporting_lines`; mitigasi dengan melakukan sinkronisasi dua kolom tersebut **hanya di dalam RPC atomik tunggal**.

---

## Fase 2: G13C — Advanced RBAC & Scope-Based Delegation

- **Tujuan:** Menambahkan permission granular berbasis scope (`global`, `company`, `business_unit`, `department`, `branch`), role tambahan (`super_admin`, `company_admin`, `hr_manager`, `finance_approver`, `department_manager`, `employee_self`), serta delegasi sementara dengan audit log.
- **Perubahan Database (`0013_g13c_advanced_rbac.sql`):**
  - Tabel baru: `roles`, `permissions`, `role_permissions`, `user_role_assignments`, `permission_delegations`, `rbac_audit_logs`.
  - Fungsi SQL: `has_permission(text, text, uuid)`, `get_my_permissions()`, `admin_assign_user_role(...)`, `manage_permission_delegation(...)`.
  - Pembaruan terukur pada `get_hr_analytics` / `get_workforce_analytics` / query departemen agar manajer departemen yang punya permission `analytics.enterprise.read` (scope `department`) dapat melihat ringkasan unitnya tanpa melihat PII di luar scope.
- **RPC & Service:**
  - `src/features/rbac/rbacService.ts`, helper React hook `usePermission(code, scope?)`, pembaruan `useAuth` & `ProtectedRoute` agar tetap kompatibel dengan `role` lama sambil mendukung `permissions[]`.
- **Perubahan Frontend:**
  - Halaman `/admin/access-control` (Manajemen Role & Permission, Penugasan Role per Scope, Delegasi Aktif & Audit Log).
- **Keamanan & Pengujian:**
  - Uji penolakan self-elevation, uji pemisahan Finance vs PII/KTP/Selfie, uji delegasi kedaluwarsa/revoked, uji backward-compatibility akun `admin` dan `employee` eksisting.
  - Unit tests `tests/unit/g13c-rbac.test.tsx` + SQL tests `supabase/tests/g13c_rbac_acceptance.sql`.
- **Dependensi & Risiko:** Bergantung pada tabel `business_units`, `departments`, `branches` (`G13B`). Risiko utama adalah mengunci admin eksisting saat transisi; mitigasi via fallback kompatibel untuk role `'admin'` selama belum dimigrasikan ke `user_role_assignments`.

---

## Fase 3: G13D — Configurable Approval Matrix & Finance Stage

- **Tujuan:** Memungkinkan HR/Super Admin menyusun workflow persetujuan multi-tahap (`solid_manager` → `department_head` → `hr` → `finance`) dengan kondisi, delegasi approver, eskalasi SLA manual-terkontrol, dan linimasa keputusan terpadu.
- **Perubahan Database (`0014_g13d_approval_matrix.sql`):**
  - Tabel baru: `approval_workflows`, `approval_workflow_steps`, `approval_instances`, `approval_step_decisions`.
  - Penambahan kolom `approval_instance_id uuid NULL` pada `leave_requests`, `overtime_requests`, `attendance_correction_requests`.
  - RPC: `admin_upsert_approval_workflow`, `process_approval_action`, `admin_escalate_overdue_approvals`, `get_my_pending_approvals`, `get_approval_instance_history`.
- **RPC & Service:**
  - `src/features/approvals/approvalEngineService.ts`, `approvalMatrixSchemas.ts`.
  - Adapter ringan pada `leaveService.ts`, `overtimeService.ts`, dan `attendanceCorrectionService.ts` agar pengajuan baru menampilkan seluruh tahapan dinamis (mis. tahap Finance pada lembur).
- **Perubahan Frontend:**
  - Halaman `/admin/approval-workflows` (Builder matriks kondisi, urutan tahap, SLA, dan antrean eskalasi SLA).
  - Pusat Tugas Persetujuan Terpadu di ruang kerja manajer/HR/Finance dengan dukungan label delegasi.
- **Keamanan & Pengujian:**
  - Penolakan mutasi langsung pada `approval_step_decisions`, pencegahan self-approval lintas delegasi, lock deterministik dengan modul absensi/cuti FEFO/payroll final.
  - Unit tests `tests/unit/g13d-approval-matrix.test.tsx` + SQL tests `supabase/tests/g13d_approval_acceptance.sql`.
- **Dependensi & Risiko:** Bergantung pada `G13B` (garis pelaporan & kepala departemen) dan `G13C` (`has_permission` & `permission_delegations`). Risiko utama: pengajuan `pending` pra-G13D; mitigasi melalui eksekusi dual-mode (`approval_instance_id IS NULL` tetap diproses jalur G6–G8).

---

## Fase 4: Future — Multi-Company Activation & Consolidated Group Reporting

- **Tujuan:** Mengaktifkan banyak entitas hukum (`companies`), memisahkan konfigurasi kerja, geofence cabang per perusahaan, kebijakan payroll/cuti/lembur per perusahaan, serta menyajikan dashboard konsolidasi grup vs per perusahaan.
- **Perubahan Database (`0015_g14_multi_company.sql` & lanjutan):**
  - Tabel baru: `companies`, `company_configs`, `employee_company_memberships`.
  - Menambahkan `company_id` pada `departments`, `employees`, `office_locations`, `payroll_periods`, `leave_policies`, `overtime_policies`, `workforce_policies` dengan prosedur **backfill wajib** ke perusahaan awal pemilik sebelum constraint unik diubah dari global menjadi scoped `(company_id, code)`.
  - Mengubah `idx_office_locations_singleton_active` menjadi per `(company_id, branch_id)` dan memperbarui `record_check_in` / `record_check_out` agar memvalidasi koordinat berdasarkan cabang penugasan karyawan.
- **Perubahan Frontend & Pelaporan:**
  - Pengalih konteks perusahaan (*Company Switcher*) di header bagi user multi-company (`global` / multi-`company_admin`).
  - Halaman `/admin/companies` & perluasan `AdminWorkforceAnalyticsPage.tsx` dengan mode **Per Perusahaan**, **Per Departemen**, dan **Konsolidasi Grup**.
- **Dependensi & Risiko:** Memerlukan jendela migrasi & strategi *backfill* yang disetujui pemilik karena memodifikasi constraint keunikan dan index singleton geofence yang saat ini melindungi G3–G8.
