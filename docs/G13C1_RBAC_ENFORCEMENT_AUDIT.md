# G13C.1 — RBAC Enforcement & Operational Integration Audit

> **Status:** `AUDIT & PLANNING ONLY` — Tidak ada perubahan kode aplikasi, tidak ada migrasi SQL baru, tidak ada eksekusi SQL, dan tidak ada deployment.  
> **Tanggal Audit:** 19 Desember 2026  
> **Referensi:** Migrasi `0001`–`0013`, [ENTERPRISE_RBAC_MATRIX.md](file:///c:/Users/angga/Downloads/PeopleInsight/docs/ENTERPRISE_RBAC_MATRIX.md), [G13C_IMPLEMENTATION_NOTES.md](file:///c:/Users/angga/Downloads/PeopleInsight/docs/G13C_IMPLEMENTATION_NOTES.md).

---

## 1. Ringkasan Eksekutif Temuan Audit

Saat ini mesin RBAC G13C (`0013_g13c_advanced_rbac.sql`) baru mengontrol **5 RPC administrasi RBAC** itu sendiri (`admin_upsert_role_permissions`, `admin_assign_user_role`, `manage_permission_delegation`, `admin_revoke_permission_delegation`, `admin_list_rbac_overview`). Seluruh **modul operasional G1–G8 dan G13B** masih bergantung sepenuhnya pada:
- `public.is_admin()` (`profiles.role = 'admin'`) untuk operasi admin/HR/keuangan/analitik.
- `public.is_active_employee()` + `public.current_employee_id()` untuk akses mandiri (*self-service*).
- `assigned_manager_id = public.current_employee_id()` untuk tinjauan manajer tahap pertama.
- `<ProtectedRoute allowedRole="admin" | "employee" />` dan daftar menu statis di `AppShell.tsx` pada frontend.

Mengganti `is_admin()` menjadi `has_permission()` secara seragam **berbahaya jika dilakukan tanpa pemilahan**, karena:
1. Akses mandiri karyawan (*self-service*) wajib tetap dikunci pada kepemilikan baris (`employee_id = current_employee_id()`), bukan permission umum.
2. Hak akses `finance_approver` dan `department_manager` tidak boleh membuka tabel/bucket PII sensitif karyawan (`employee_documents`, `attendance-photos`, komponen pribadi yang tidak relevan).
3. Hak akses berbasis scope (`business_unit`, `department`, `branch`) harus terikat ke organisasi karyawan target (`employees.department_id`, `employees.home_branch_id`, `departments.business_unit_id`) agar tidak bocor lintas unit/cabang.

---

## 2. Inventaris RPC Operasional (8 Modul): Otorisasi Saat Ini vs Target

Legenda kolom:
- **Self**: Akses karyawan untuk data/tindakan miliknya sendiri.
- **Mgr**: Akses manajer/atasan (`assigned_manager_id`, `department_manager`, atau delegasi).
- **Fin**: Akses `finance_approver` dalam scope.
- **Ubah?**: `Keep` = pertahankan guard kepemilikan/perilaku saat ini; `Enforce` = tambahkan/alihkan ke `has_permission()` ber-scope (dengan tetap menjaga legacy admin fallback); `Extend` = pertahankan guard saat ini + dukung delegasi/scope secara terkontrol.

### Modul 1 — Employee Management (`0001`, `0002`, `0006`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `admin_list_provisioned_profiles` | `is_admin()` | `employee.view` / `employee.manage` | `global` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_department` | `is_admin()` | `organization.manage` | `global` / `department` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_employee` | `is_admin()` | `employee.create` (baru) / `employee.update` (ubah) | `department` (departemen target & lama) | Tidak | Tidak | Tidak | Enforce |
| `admin_set_employee_status` | `is_admin()` | `employee.manage` | `department` (dari `employees.department_id`) | Tidak | Tidak | Tidak | Enforce |
| `import_employee_rows` *(juga di Data/Reports)* | `is_admin()` | `employee.create` & `employee.manage` | `global` / `department` tiap baris | Tidak | Tidak | Tidak | Enforce |
| `update_my_profile` | `is_active_employee()` + own `employee_id` | Self-service (wajib milik sendiri) | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `register_document` | `is_active_employee()` + own `employee_id` | Self-service (wajib milik sendiri) | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `review_document` | `is_admin()` | `employee.manage` *(jangan buka ke Finance/Mgr)* | `department` (milik karyawan dokumen) | Tidak | Tidak | Tidak | Enforce |
| `get_my_summary` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |

### Modul 2 — Organization Structure (`0012`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `admin_upsert_business_unit` | `is_admin()` | `organization.manage` | `global` / `business_unit` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_branch` | `is_admin()` | `organization.manage` | `global` / `branch` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_department_hierarchy` | `is_admin()` | `organization.manage` | `global` / `business_unit` / `department` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_job_grade` | `is_admin()` | `organization.manage` | `global` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_job_position` | `is_admin()` | `organization.manage` | `global` / `department` | Tidak | Tidak | Tidak | Enforce |
| `admin_assign_employee` | `is_admin()` | `employee.manage` & `organization.manage` | `department` / `branch` | Tidak | Tidak | Tidak | Enforce |
| `admin_end_employee_assignment` | `is_admin()` | `employee.manage` & `organization.manage` | `department` (dari assignment) | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_reporting_line` | `is_admin()` | `organization.manage` | `department` (milik karyawan target) | Tidak | Tidak | Tidak | Enforce |
| `admin_get_organization_tree` | `is_admin()` | `organization.view` *(non-PII)* | `global` / `business_unit` / `department` / `branch` *(filter hasil di SQL)* | Tidak | Terbatas scope | Terbatas scope | Enforce |
| `admin_get_employee_assignment_history` | `is_admin()` | `employee.view` + `organization.view` | `department` (milik karyawan target) | Tidak | Tidak | Tidak | Enforce |

### Modul 3 — Attendance, Scheduling & Corrections (`0003`, `0008`, `0010`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `admin_set_office` | `is_admin()` | `attendance.manage` | `global` / `branch` (saat ini singleton) | Tidak | Tidak | Tidak | Enforce |
| `record_check_in` / `record_check_out` | `is_active_employee()` + own `employee_id` | Self-service (geofence & kamera sendiri) | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `admin_upsert_workforce_policy` | `is_admin()` | `attendance.manage` | `global` | Tidak | Tidak | Tidak | Enforce |
| `admin_upsert_shift` / `admin_upsert_shift_template` | `is_admin()` | `attendance.manage` | `global` / `department` | Tidak | Tidak | Tidak | Enforce |
| `admin_assign_employee_schedule` / `admin_generate_schedules_from_template` | `is_admin()` | `attendance.manage` | `department` / `branch` | Tidak | Tidak | Tidak | Enforce |
| `create_attendance_correction_request` / `resubmit_*` / `cancel_*` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `manager_review_attendance_correction` | `is_active_employee()` + `assigned_manager_id = current_employee_id()` | `assigned_manager_id` **ATAU** delegasi sah `attendance.manage`/`leave.approve`? *(perlu izin eksplisit atau delegasi per karyawan)* | `department` (karyawan pengaju) | Tidak (anti self-approve) | Ya (assigned / delegate) | Tidak | Extend |
| `get_manager_attendance_corrections` | `assigned_manager_id = current_employee_id()` | Sama seperti di atas | `department` (karyawan pengaju) | Tidak | Ya | Tidak | Extend |
| `review_attendance_correction` | `is_admin()` | `attendance.manage` | `department` (karyawan pengaju) | Tidak (anti self-approve) | Tidak | Tidak | Enforce |
| `get_attendance_correction_logs` | `is_admin()` OR own OR `assigned_manager_id` | Own / `assigned_manager_id` / `attendance.view` | `self` / `department` | Ya (own) | Ya (assigned) | Tidak | Extend |

### Modul 4 — Leave Management (`0003`, `0006`, `0007`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `create_leave_request` / `resubmit_leave_request` / `cancel_leave_request` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `manager_review_leave_request` & `get_manager_leave_requests` | `is_active_employee()` + `assigned_manager_id = current_employee_id()` | `assigned_manager_id` **ATAU** pemegang delegasi aktif `leave.approve` dari manajer yang ditugaskan | `department` (karyawan pengaju) | Tidak (anti self-approve) | Ya (assigned / delegate) | Tidak | Extend |
| `review_leave_request` | `is_admin()` | `leave.approve` & `leave.manage` (keputusan akhir HR) | `department` (karyawan pengaju) | Tidak (anti self-approve) | Tidak | Tidak | Enforce |
| `admin_escalate_leave_to_hr` | `is_admin()` | `leave.manage` | `department` (karyawan pengaju) | Tidak | Tidak | Tidak | Enforce |
| `get_leave_approval_logs` | `is_admin()` OR own OR `assigned_manager_id` | Own / `assigned_manager_id` (+ delegate) / `leave.view` | `self` / `department` | Ya (own) | Ya (assigned) | Tidak | Extend |
| `admin_upsert_leave_type` / `admin_upsert_leave_policy` | `is_admin()` | `leave.manage` | `global` | Tidak | Tidak | Tidak | Enforce |
| `admin_assign_employee_leave_policy` / `admin_attach_leave_policy_snapshot` | `is_admin()` | `leave.manage` | `department` (karyawan target) | Tidak | Tidak | Tidak | Enforce |
| `admin_adjust_leave_balance` / `admin_reverse_leave_deduction` / `admin_run_leave_accrual` / `admin_run_leave_carry_forward` / `admin_expire_leave_balances` | `is_admin()` | `leave.manage` | `department` (individu) / `global` (batch) | Tidak | Tidak | Tidak | Enforce |
| `get_my_leave_balances` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `get_employee_leave_ledger` | `is_admin()` OR own `employee_id` | Own **ATAU** `leave.view` / `leave.manage` pada scope karyawan | `self` / `department` | Ya (own) | Tidak (isolasi bawahan) | Tidak | Extend |

### Modul 5 — Overtime (`0009`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `admin_upsert_overtime_policy` | `is_admin()` | `payroll.manage` / `overtime.approve` *(HR/Admin kebijakan)* | `global` | Tidak | Tidak | Tidak | Enforce |
| `create_overtime_request` / `resubmit_overtime_request` / `cancel_overtime_request` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |
| `manager_review_overtime_request` & `get_manager_overtime_requests` | `is_active_employee()` + `assigned_manager_id = current_employee_id()` | `assigned_manager_id` **ATAU** delegasi aktif `overtime.approve` dari atasan terkait | `department` (pengaju) | Tidak (anti self-approve) | Ya (assigned / delegate) | Tidak | Extend |
| `review_overtime_request` | `is_admin()` | `overtime.approve` *(HR / Finance sesuai kebijakan tahap lanjutan G13D)* | `department` (pengaju) | Tidak (anti self-approve) | Tidak | Siap di G13D (`overtime.approve`) | Enforce |
| `get_overtime_approval_logs` | `is_admin()` OR own OR `assigned_manager_id` | Own / `assigned_manager_id` / `overtime.view` | `self` / `department` | Ya (own) | Ya | Terbatas biaya (`overtime.view`) | Extend |

### Modul 6 — Payroll (`0004`, `0009`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `admin_set_salary_component` | `is_admin()` | `payroll.manage` *(dilarang untuk `department_manager` & `finance_approver` read-only)* | `department` (karyawan) | Tidak | Tidak | Tidak | Enforce |
| `generate_payroll` | `is_admin()` | `payroll.manage` | `global` | Tidak | Tidak | Tidak | Enforce |
| `update_payroll_draft` | `is_admin()` | `payroll.manage` | `department` (karyawan record) | Tidak | Tidak | Tidak | Enforce |
| `finalize_payroll` | `is_admin()` | `payroll.approve` | `global` | Tidak | Tidak | **Ya** | Enforce |
| `mark_payroll_paid` | `is_admin()` | `payroll.approve` | `global` | Tidak | Tidak | **Ya** | Enforce |
| `get_my_payslips` | `is_active_employee()` + own `employee_id` (hanya `finalized`) | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |

### Modul 7 — Workforce Analytics (`0005`, `0011`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `refresh_attendance_facts` | `is_admin()` | `attendance.manage` atau `reports.view` + `attendance.view` *(disarankan `attendance.manage`)* | `global` | Tidak | Tidak | Tidak | Enforce |
| `get_hr_analytics` | `is_admin()` | `reports.view` | `global` / `department` (filter `p_department_id`) | Tidak | Hanya jika diberi `reports.view` pada departemennya | Hanya metrik non-PII (`reports.view`) | Enforce |
| `get_workforce_analytics` | `is_admin()` | `reports.view` | `global` / `business_unit` / `department` / `branch` | Tidak | Terbatas scope `department` tanpa ekspor PII | Terbatas biaya lembur (`reports.view`) | Enforce |
| `get_my_workforce_summary` | `is_active_employee()` + own `employee_id` | Self-service | `self` | Ya (own) | Tidak | Tidak | **Keep** |

### Modul 8 — Reports & Data Management (`0005`)

| RPC | Mekanisme Saat Ini | Permission Target | Scope Target | Self | Mgr | Fin | Status |
|---|---|---|---|---|---|---|---|
| `get_hr_report` | `is_admin()` | `reports.view` (dan `reports.export` saat mengunduh CSV di UI, plus filter `payroll.view` untuk laporan payroll) | `global` / `department` (`p_department_id`) | Tidak | Terbatas `attendance`/`leave` scope sendiri (bukan `payroll`) | Terbatas `payroll` & `overtime` (bukan dokumen/PII) | Enforce |

---

## 3. Ketidaksesuaian Frontend Visibility vs Backend Authorization

Pemeriksaan `src/app/router.tsx`, `src/app/layouts/AppShell.tsx`, `src/features/auth/ProtectedRoute.tsx`, dan halaman operasional menemukan **5 ketidaksesuaian nyata**:

1. **Menu & Rute Admin Terkunci ke Biner `profiles.role` (`ProtectedRoute.tsx` & `AppShell.tsx`):**
   - `AppShell.tsx` menampilkan semua 15 menu admin (termasuk `Payroll`, `Kontrol akses`, `Karyawan`, `Organization Structure`, `Analitik SDM`, `Manajemen data`) kepada siapa pun yang memiliki `context.role === 'admin'` — tanpa memeriksa `usePermission(...)`. Akibatnya, jika seorang admin dipersempit rolenya melalui `user_role_assignments` menjadi hanya `hr_manager` (tanpa `access_control.manage`) atau `finance_approver`, UI tetap menampilkan tombol aksi di halaman lain, lalu gagal `FORBIDDEN` saat RPC ditegakkan.
   - Sebaliknya, akun `profiles.role = 'employee'` yang menerima delegasi `leave.approve` atau penugasan `finance_approver` / `department_manager` di `user_role_assignments` tetap tertolak `<ProtectedRoute allowedRole="admin" />` pada `/admin/*`.
2. **Adopsi `usePermission()` Belum Merata di UI:**
   - Dari seluruh file `src/`, hanya [AdminRbacPage.tsx](file:///c:/Users/angga/Downloads/PeopleInsight/src/features/rbac/AdminRbacPage.tsx) yang memanggil `usePermission('access_control.manage')`, bahkan tombol simpan/edit pada `RbacMatrixPanels` & `RbacAssignmentDelegationPanels` belum dinonaktifkan ketika pengguna hanya memiliki `access_control.view`.
   - Tidak satu pun halaman pada Modul 1–8 (`AdminEmployeesPage`, `AdminOrganizationPage`, `AdminPayrollPage`, `AdminAnalyticsPage`, `AdminWorkforceAnalyticsPage`, `AdminLeavesPage`, `AdminOvertimePage`, `AdminAttendanceCorrectionsPage`, dll.) yang sudah menyembunyikan/menonaktifkan CTA berdasarkan `usePermission(...)` (misal menyembunyikan tombol `Finalisasi periode` untuk staf tanpa `payroll.approve`, atau `Ekspor CSV` tanpa `reports.export`).
3. **Delegasi Approval Terbuka di RBAC, Belum Terhubung ke RPC Approval Manajer:**
   - Di `0013`, pengguna dapat mendelegasikan `leave.approve` atau `overtime.approve` lewat `manage_permission_delegation`, dan `has_permission()` mengembalikan `true` bagi penerima delegasi.
   - Namun `manager_review_leave_request` (`0006`), `manager_review_overtime_request` (`0009`), dan `manager_review_attendance_correction` (`0010`) tetap memvalidasi `assigned_manager_id = current_employee_id()` dan **belum membaca `permission_delegations`** maupun RLS `leave_requests`/`overtime_requests`/`attendance_correction_requests` untuk penerima delegasi!
4. **`finance_approver` Terjepit Between-Role pada RLS & Storage:**
   - Matriks `0013` memetakan `finance_approver` dengan `payroll.view`, `payroll.approve`, `overtime.view`, `overtime.approve`, `reports.view`, `reports.export`.
   - Namun RLS tabel `payroll_periods`, `payroll_records`, dan `overtime_requests` hanya mengizinkan `SELECT` bagi `public.is_admin()` (atau pemilik/manajer), sedangkan jika `finance_approver` diberi `profiles.role = 'admin'`, ia otomatis lolos RLS `employee_documents`, `attendances`, serta bucket storage `employee-documents` dan `attendance-photos` yang masih menggunakan `public.is_admin()` — berisiko membocorkan PII karyawan (KTP, ijazah, foto selfie) ke Finance.
5. **Kueri Langsung `supabase.from(...)` pada Frontend Service:**
   - Banyak halaman admin masih membaca daftar via `supabase.from('employees' | 'payroll_records' | 'attendances' | 'employee_documents' | 'leave_requests').select(...)` secara langsung dan hanya mengandalkan RLS. Jika integrasi RBAC hanya mengubah RPC tanpa menyelaraskan **RLS `SELECT` policy** (dengan batasan scope & isolasi PII), pengguna scoped seperti `department_manager` atau `finance_approver` akan melihat error kosong atau kebocoran data pada tabel non-RPC.

---

## 4. Pemetaan Permission & Scope (`0013` → Operasional)

### A. Pemetaan Scope Entitas ke Karyawan Target
Karena scope `company` adalah kontrak cadangan (`0013`), penentuan scope efektif sebuah aksi terhadap `target_employee_id` di PostgreSQL dilakukan deterministik dari:
- **Scope `department`**: `employees.department_id` (dan dukungan penugasan aktif di `employee_assignments` bila relevan untuk view; mutasi master memakai departemen utama `employees.department_id`).
- **Scope `business_unit`**: diturunkan otomatis melalui `rbac_scope_covers('business_unit', held_id, 'department', emp.department_id)` — sudah tersedia di `0013`.
- **Scope `branch`**: `employees.home_branch_id` (atau penugasan cabang aktif dari `0012`).
- **Pembatasan Silang Mutlak:** Sesuai aturan `0013`, izin pada `branch(B)` tidak pernah lolos untuk pemeriksaan `department(D)`, dan izin pada `department(D)` tidak lolos untuk pemeriksaan `branch(B)`.

### B. Helper Baru yang Disarankan pada Fase Implementasi Integrasi (G13C.2)
1. `public.has_employee_permission(p_permission_code text, p_employee_id uuid) RETURNS boolean`:
   Memeriksa apakah pemanggil memegang `p_permission_code` pada scope `'global'`, atau pada `'department'` milik `p_employee_id` (`employees.department_id`, yang otomatis mencakup `'business_unit'` induk via `rbac_scope_covers`), atau pada `'branch'` (`employees.home_branch_id`).
2. `public.has_delegated_manager_approval(p_permission_code text, p_assigned_manager_id uuid, p_target_employee_id uuid) RETURNS boolean`:
   Mengizinkan peninjauan tahap manajer **hanya jika** `p_assigned_manager_id = current_employee_id()`, ATAU pemanggil adalah penerima `permission_delegations` aktif yang sah **dari `p_assigned_manager_id`** untuk `p_permission_code` pada scope departemen karyawan pemohon (dan `auth.uid()` bukan pemohon sendiri!). Ini menjaga agar delegasi tidak membuka akses ke bawahan manajer lain yang tidak mendelegasikan!

---

## 5. Risiko Kompatibilitas & Mitigasi Wajib

| Risiko | Dampak Jika Salah Langkah | Mitigasi |
|---|---|---|
| **Memutus Legacy Admin tanpa `user_role_assignments`** | Admin demo eksisting gagal menjalankan operasi HR/Payroll. | Semua pemeriksaan baru memanggil `has_permission()` / `has_employee_permission()`, yang mempertahankan fallback `super_admin` bagi `profiles.role = 'admin'` selama belum punya baris di `user_role_assignments`. |
| **Mengganti `is_active_employee()` ownership check** | Karyawan dengan izin luas atau bug RPC bisa mengedit profil/absen/cuti orang lain. | Semua 17+ RPC *self-service* tidak diubah ke `has_permission()`; kepemilikan `employee_id = current_employee_id()` dan `is_active_employee()` tetap wajib mutlak. |
| **Finance melihat PII (KTP / Selfie / Dokumen)** | Pelanggaran aturan keamanan #6 (`Finance must not receive unnecessary employee PII`). | RLS `employee_documents`, `attendances`, bucket `employee-documents`, `attendance-photos`, `leave-evidence`, dan `correction-evidence` **tetap** menolak `finance_approver` dan `department_manager` yang tidak di-assign; `finance_approver` hanya membaca `payroll_*`, `overtime_requests` (kolom non-medis), dan ringkasan biaya laporan. |
| **`ProtectedRoute allowedRole="admin"` memblokir `finance_approver` yang `profiles.role = 'employee'`** | `finance_approver` atau scoped `hr_manager` tidak bisa mengakses `/admin/payroll` atau `/admin/overtime`. | Perluas `ProtectedRoute` agar dapat menerima `allowedPermissions` opsional di samping `allowedRole` (atau rute admin terotorisasi `anyAdminAccessPermission`) secara aditif tanpa mengubah rute G1–G8 eksisting untuk admin/employee biasa. |
| **Migrasi `0007`–`0013` belum diterapkan ke produksi** | Script integrasi RBAC bisa gagal jika mengasumsikan `0007`–`0011` sudah ada saat pengujian parsial. | Gunakan `to_regclass(...)` bila perlu atau deklarasikan ketergantungan berurutan eksplisit pasca-`0013` pada rencana migrasi G13C.2. |

---

## 6. Strategi Migrasi & Urutan Tugas Implementasi (Rencana G13C.2, Sebelum G13D)

Karena pekerjaan G13C.1 ini adalah **audit & rencana**, implementasi penegakan disarankan dibagi menjadi **3 langkah kecil terkontrol (`G13C.2`)** sebelum masuk ke `G13D`:

1. **Task G13C.2A — SQL Permission Enforcement & Delegation Bridge (`0014_g13c_operational_enforcement.sql`):**
   - Tambahkan helper `has_employee_permission()` dan `has_delegated_manager_approval()` (ketat hanya dari `assigned_manager_id` ke delegasinya + anti self-approval + cek `revoked_at`/`valid_until`).
   - Perbarui guard RPC admin/HR/Finance di Modul 1–8 (`employee`, `organization`, `attendance/shifts/corrections`, `leave`, `overtime`, `payroll`, `analytics/reports`) agar memeriksa `has_permission()` / `has_employee_permission()` alih-alih semata-mata `is_admin()`, sambil mempertahankan seluruh RPC *self-service* tidak berubah.
   - Perluas RLS `SELECT` secara selektif hanya pada tabel operasional non-PII yang dibutuhkan oleh `finance_approver` (`payroll_periods`, `payroll_records`, `overtime_requests`, `overtime_approval_logs`) dan `department_manager` (`employee_assignments`, `attendances` non-foto / atau via RPC `get_workforce_analytics` terfilter scope) serta penerima delegasi aktif pada `leave_requests`/`overtime_requests`/`attendance_correction_requests`. Pertahankan isolasi mutlak pada `employee_documents` & storage buckets sensitif.
2. **Task G13C.2B — Frontend UI & Route Permission Alignment:**
   - Perbarui `ProtectedRoute` agar mendukung prop opsional `requiredPermissions?: string[]` (tetap backward-compatible dengan `allowedRole="admin" | "employee"`).
   - Perbarui `AppShell.tsx` agar menu sidebar hanya merender modul yang diizinkan oleh `usePermission(...)` (selalu true untuk legacy admin fallback, terfilter untuk scoped role).
   - Pasang `usePermission(...)` pada tombol sensitif di `AdminRbacPage` (`access_control.manage`), `AdminPayrollPage` (`payroll.manage` vs `payroll.approve`), `AdminEmployeesPage` (`employee.create`/`update`/`manage`), `AdminOrganizationPage` (`organization.manage`), `AdminLeaveManagementPage` (`leave.manage`), serta tombol `Ekspor CSV` (`reports.export`) dan halaman analytics (`reports.view`).
   - Tambahkan tab/indikator delegasi aktif pada ruang persetujuan tim (`EmployeeLeavesPage`, `EmployeeOvertimePage`, `EmployeeAttendanceCorrectionsPage`) jika pengguna memiliki `delegated_grants`.
3. **Task G13C.2C — Regression & Security Verification:**
   - Buat `supabase/tests/g13c_operational_enforcement_acceptance.sql` + unit tests frontend untuk setiap matrix ketidakcocokan di Bagian 7.

---

## 7. Matriks Uji Regresi Wajib (G13C.2)

| ID Uji | Skenario | Hasil yang Diharapkan |
|---|---|---|
| **ENF-01** | Legacy Admin (`profiles.role='admin'`, 0 rows `user_role_assignments`) menjalankan semua RPC G1–G8 & G13B | **PASS** — Seluruh alur lama tetap bekerja identik (zero lockout). |
| **ENF-02** | Karyawan biasa (`employee_self`) mencoba memanggil `review_leave_request`, `finalize_payroll`, `admin_upsert_employee`, `get_workforce_analytics` | **REJECT (`FORBIDDEN`)** — Tidak ada tambahan privilege. |
| **ENF-03** | Karyawan lain tidak bisa mengubah profil/absensi/cuti/lembur milik rekannya | **REJECT** — Guard `is_active_employee()` & `current_employee_id()` tetap utuh. |
| **ENF-04** | `hr_manager` global menyetujui cuti, mengelola organisasi, dan men-generate draft payroll (`generate_payroll`), tetapi mencoba memfinalisasi (`finalize_payroll` butuh `payroll.approve`) atau mengubah RBAC (`access_control.manage`) | Draft **PASS**; finalisasi & RBAC write **REJECT (`FORBIDDEN`)**. |
| **ENF-05** | `finance_approver` memfinalisasi payroll (`finalize_payroll`), menandai bayar (`mark_payroll_paid`), dan mengekspor laporan biaya, tetapi mencoba membuka `employee_documents` (KTP/Ijazah) atau `attendance-photos` atau `review_document` | Payroll finalisasi & ekspor biaya **PASS**; akses PII/dokumen/foto **REJECT / 0 rows**. |
| **ENF-06** | `department_manager` pada Dept A mencoba memanggil `admin_upsert_employee` atau `get_workforce_analytics` untuk Dept B atau Cabang lain | Dept A (jika diizinkan) **PASS**; Dept B & Cabang lain **REJECT (`FORBIDDEN`)**. |
| **ENF-07** | Manajer A mendelegasikan `leave.approve` (Dept A, valid sekarang) ke Karyawan C → Karyawan C menyetujui izin bawahan Manajer A (Dept A) | **PASS** selama valid; **REJECT (`FORBIDDEN`)** jika untuk bawahan Dept B, setelah `revoked_at` diisi, setelah `valid_until` lewat, atau jika pengaju adalah Karyawan C sendiri. |
| **ENF-08** | Front-end `AppShell` & `AdminPayrollPage` / `AdminRbacPage` untuk pengguna berizin `access_control.view` atau `payroll.approve` saja | Menu & tombol mutasi tersembunyi/disabled sesuai `usePermission`, namun backend tetap menolak pemanggilan RPC langsung. |
