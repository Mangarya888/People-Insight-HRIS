# PeopleInsight HRIS 2.0 — Enterprise Architecture Blueprint (G13A)

> **Status:** `DESIGN ONLY (G13A)` — Belum ada perubahan skema SQL, kode produksi, atau deployment.  
> **Kebijakan Anggaran:** Rp0 (React 19, TypeScript, Tailwind CSS v4, Supabase Auth/PostgreSQL/RLS/RPC/Storage, Recharts, jsPDF, Vercel Hobby).  
> **Kompatibilitas Wajib:** Seluruh modul `G1`–`G8` tetap berjalan utuh tanpa memutus kontrak RPC atau data historis yang ada.

---

## 1. Ringkasan Temuan Arsitektur Eksisting (`0001`–`0011`)

Inspeksi terhadap migrasi `0001`–`0011`, tipe domain, dan auth layer mengidentifikasi lima karakteristik inti yang menjadi titik awal evolusi Enterprise:

1. **Otorisasi Biner (`admin` vs `employee`):** `public.profiles.role` dibatasi oleh `CHECK (role IN ('admin', 'employee'))`, dengan helper `public.is_admin()`, `public.current_employee_id()`, dan `public.is_active_employee()`. Atasan (`manager`) bukan role RBAC terpisah, melainkan relasi hierarki `employees.manager_id`.
2. **Asumsi Perusahaan & Kantor Tunggal (*Single-Tenant / Single-Office*):**
   - `public.office_locations` mengunci maksimal satu baris aktif global melalui `idx_office_locations_singleton_active`.
   - `public.departments.code` dan `public.employees.employee_code` bersifat `UNIQUE` secara global.
   - `public.payroll_periods` (`UNIQUE(period_start)`), `workforce_policies`, `overtime_policies`, dan `leave_policies` belum memiliki `company_id`.
3. **Struktur Organisasi Datar:** Karyawan terikat pada satu `department_id` dan kolom teks bebas `employees.position` tanpa entitas `business_units`, `branches`, `job_positions`, `job_grades`, maupun penugasan lintas-departemen.
4. **Tiga Mesin Persetujuan Terpisah yang Di-hardcode 2 Tahap:** `leave_requests` (`0006`/`0007`), `overtime_requests` (`0009`), dan `attendance_correction_requests` (`0010`) masing-masing menjalankan alur tetap `manager` → `hr` secara terpisah tanpa dukungan tahap `finance`, delegasi sementara, atau konfigurasi level berbasis kebijakan.
5. **Pelaporan Single-Company:** `get_hr_analytics` (`0005`) dan `get_workforce_analytics` (`0011`) hanya dapat dipanggil `is_admin()` secara global tanpa pemfilteran batas perusahaan (`company_id`), unit bisnis, atau cabang.

---

## 2. Target Arsitektur Enterprise (Multi-Company & Modular)

Arsitektur Enterprise dirancang dengan **Shared-Database, Row-Isolated Multi-Company Architecture** di atas PostgreSQL + RLS Supabase yang sudah ada (Rp0 tanpa server terpisah atau tenant DB terpisah):

```
[ React 19 + Strict TS Frontend ]
   ├─ Auth & Context Layer: get_my_session_context() + permission resolver (scoped claims)
   ├─ UI Modules: Org Structure (G13B) | RBAC & Delegation (G13C) | Approval Matrix (G13D) | Multi-Company (Future)
   └─ Reporting: Company Dashboard | Department Dashboard | Consolidated Group Dashboard (Recharts + Safe CSV)
            │
            ▼  (Authorized SECURITY DEFINER RPCs & RLS-protected SELECTs)
[ PostgreSQL + RLS + Supabase Storage ]
   ├─ Core Tenancy (Additive): companies, company_settings, employee_company_memberships
   ├─ Org Intelligence (G13B): business_units, branches (link ke office_locations), job_grades, job_positions,
   │                          employee_assignments (primary + cross-department secondary), reporting_lines
   ├─ RBAC Engine (G13C): roles, permissions, role_permissions, user_role_assignments (company/dept scope),
   │                     permission_delegations
   ├─ Approval Engine (G13D): approval_workflows, approval_workflow_steps, approval_instances,
   │                         approval_step_decisions, approval_delegations
   └─ Legacy Compatible Core (G1-G8): profiles, departments, employees, attendances, leave_*, overtime_*, payroll_*
```

---

## 3. Desain Lima Pilar Enterprise

### A. Multi-Company Readiness
- **Company Master & Config:** Tabel `companies` (`id`, `code`, `legal_name`, `tax_id_demo`, `timezone` default `'Asia/Makassar'`, `currency` default `'IDR'`, `is_active`) dan `company_configs` (parameter kerja, format kode karyawan, batas kebijakan).
- **Company Boundaries & Membership:** Relasi eksplisit `employee_company_memberships` atau kolom nullable-lalu-terbackfill `company_id` pada entitas operasional (`departments`, `branches`, `payroll_periods`, `leave_policies`, `overtime_policies`, `workforce_policies`).
- **Strategi Isolasi Data:** Tidak mengasumsikan karyawan lama langsung memiliki perusahaan sebelum strategi migrasi dijalankan. Selama masa transisi (`G13B`–`G13D`), perusahaan default opsional tidak memaksa pemutusan query G1–G8; saat aktivasi multi-company, helper SQL `has_company_access(p_company_id)` memeriksa membership/role scoped sebelum mengembalikan data di RLS maupun RPC.
- **Resolusi Singleton Kantor:** `idx_office_locations_singleton_active` harus direlaksasi secara terencana menjadi `UNIQUE(company_id, branch_id) WHERE is_active = true` hanya pada fase migrasi cabang/multi-company agar `check_in`/`check_out` G3/G8 tetap berjalan untuk mode single-office saat ini.

### B. Organization Intelligence
- **Hierarki Perusahaan & Unit Bisnis:** `companies` → `business_units` (opsional lintas cabang) → `departments` (diperluas dengan `parent_department_id`, `business_unit_id`, `branch_id`, `company_id`).
- **Cabang (`branches`):** Terhubung opsional ke `office_locations` (koordinat, radius, timezone) untuk memetakan lokasi fisik kerja karyawan.
- **Jabatan & Pangkat (`job_positions`, `job_grades`):** Menggantikan ketergantungan pada string bebas `employees.position` secara bertahap. `employees.position` tetap dipertahankan & disinkronkan dari `job_positions.title` demi kompatibilitas penuh G1–G8.
- **Penugasan Karyawan & Garis Pelaporan (`employee_assignments`, `reporting_lines`):**
  - Mendukung penugasan **utama (`primary`)** — disinkronkan ke `employees.department_id` dan `employees.manager_id` — serta penugasan **sekunder/proyek lintas-departemen (`secondary` / `acting`)** dengan `effective_from`/`effective_to`.
  - Mendukung `solid_line` (garis struktural langsung) dan `dotted_line` (garis fungsional/proyek). Persetujuan operasional default memakai penugasan utama agar tidak menimbulkan kebingungan otoritas.

### C. Permission Architecture (Fine-Grained RBAC)
- **Mempertahankan Kontrak Dasar `profiles.role`:** Kolom `profiles.role` tetap `'admin' | 'employee'` sebagai *base account safety boundary* sehingga `ProtectedRoute` dan seluruh RPC G1–G8 yang memeriksa `is_admin()` tidak rusak.
- **Matriks Permission Berbasis Domain:** Role sistem baru (`super_admin`, `company_admin`, `hr_manager`, `finance_approver`, `department_manager`, `employee_self`) dipetakan ke permission granular (`module.resource.action`, misalnya `payroll.period.finalize`, `leave.request.approve_hr`, `analytics.company.read`, `org.structure.manage`).
- **Scope:** Setiap `user_role_assignments` memiliki `scope_type` (`global`, `company`, `business_unit`, `department`, `branch`) serta `scope_id`.
- **Delegasi Sementara:** `permission_delegations` berjangka waktu (`valid_from`, `valid_until`, `revoked_at`) dengan larangan delegasi berantai tanpa batas (*no re-delegation*) dan audit log immutable.

### D. Configurable Approval Engine
- **Template Multi-Level Berbasis Modul:** `approval_workflows` mendukung modul `leave`, `overtime`, `attendance_correction`, dan `payroll_adjustment`/`expense` di masa depan.
- **Tahap yang Didukung:** `direct_manager` (solid-line), `department_head`, `hr`, `finance`, `specific_role`, atau `specific_employee`.
- **Delegated Approver & Escalation:** Jika approver utama berhalangan/cuti atau melampaui SLA jam kerja (`escalation_after_hours`), sistem mendukung klaim oleh delegasi aktif yang sah atau eskalasi terkontrol (manual HR + pemicu berbasis RPC karena keterbatasan Rp0 tanpa cron daemon berbayar).
- **Integrasi Bertahap tanpa Merusak G6–G8:** Engine baru (`G13D`) berjalan berdampingan via adapter/policy flag per modul; permintaan lama di `leave_requests`, `overtime_requests`, dan `attendance_correction_requests` tetap memakai snapshot kolom existing dan riwayat log append-only masing-masing.

### E. Enterprise Reporting & Analytics
- **Tiga Lapis Dashboard:**
  1. **Company-Level Dashboard:** Kehadiran, lembur, cakupan shift, dan payroll per perusahaan.
  2. **Department / Branch Dashboard:** Terbuka untuk manajer departemen hanya pada ruang lingkup (`scope_id`) yang diizinkan RBAC.
  3. **Consolidated Group Reporting:** Agregasi lintas entitas perusahaan bagi role `global` (`super_admin` / `group_exec`) dengan konversi eksplisit hanya untuk mata uang sejenis (`IDR`) atau tampilan terpisah per mata uang perusahaan.
- **Permission-Aware RPCs:** Semua KPI tetap bersumber dari PostgreSQL nyata (memperpanjang pola `get_workforce_analytics` di `0011`), memfilter baris berdasarkan `has_permission(actor, 'analytics.*.read', scope)` di sisi server, dan mengekspor CSV aman dengan proteksi formula injection.

---

## 4. Strategi Kompatibilitas G1–G8 & Risiko Konflik

| Area Risiko | Sumber Konflik di `0001`–`0011` | Strategi Mitigasi Wajib |
|---|---|---|
| **`is_admin()` & `profiles.role`** | 40+ policy & RPC mengandalkan `is_admin()` (`profiles.role = 'admin'`). | Jangan hapus `profiles.role`; gunakan `is_admin()` sebagai fallback `super_admin` penuh selama migrasi `G13C`, lalu tambahkan `has_permission(...)` secara aditif. |
| **`employees.manager_id` vs `reporting_lines`** | `0006`, `0009`, `0010` membaca `employees.manager_id` & memanggil serialisasi siklus `pg_advisory_xact_lock` khusus hierarki. | Penugasan `primary` pada `employee_assignments` / `reporting_lines` wajib disinkronkan secara atomik dengan `employees.manager_id` dan `employees.department_id` menggunakan lock serialisasi yang sama. |
| **`office_locations` Singleton** | `idx_office_locations_singleton_active` memblokir >1 lokasi aktif untuk G3 absensi. | Jangan ubah index ini di `G13B`–`G13D`; ubah hanya pada tahap **Multi-Company/Branch Activation** bersamaan dengan pembaruan `record_check_in`/`record_check_out` agar memilih kantor berdasarkan `branch_id` karyawan. |
| **Unique Code Constraints Global** | `departments.code` & `employees.employee_code` unik global. | Pertahankan unik global sampai `company_id` NOT NULL terpasang di fase Multi-Company, lalu migrasikan menjadi `UNIQUE(company_id, code)` dengan *backfill* terkontrol. |
| **Tiga Alur Persetujuan Eksisting** | Pengajuan `pending` di `leave_requests`, `overtime_requests`, dan `attendance_correction_requests` memakai `approval_stage IN ('manager','hr','returned','completed')`. | Pertahankan state machine lama untuk seluruh record aktif saat upgrade; perkenalkan kolom opsional `approval_instance_id` di `G13D` agar pengajuan lama selesai di jalur lama sedangkan pengajuan baru mengikuti matriks. |
| **Payroll Snapshot Final** | `payroll_records` berstatus `finalized` tidak boleh berubah meski karyawan pindah departemen/perusahaan/jabatan. | Seluruh laporan & slip payroll historis tetap membaca `*_snapshot` pada `payroll_records`; perubahan di `employee_assignments` hanya berlaku efektif maju (*forward-effective*). |
