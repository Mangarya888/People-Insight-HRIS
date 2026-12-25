# PeopleInsight Enterprise HRIS — G15 UAT Persona Matrix

> **Versi:** 1.0 (G15 Preparation) · **Tanggal:** 20 Desember 2026  
> **Keselarasan PRD & Enterprise HRIS 2.0:** Mempertahankan **5 akun uji dasar (`PI-HQ`)** sesuai PRD untuk demo akademik inti, dilengkapi **persona ekstensi lokal (`P0`, `P7`–`P9`)** khusus di Supabase lokal `127.0.0.1` guna menguji RBAC Enterprise (`G13C`), Approval Engine (`G13D`), dan Multi-Company Isolation (`G14`/`0024`) secara menyeluruh dengan biaya **Rp0**.  
> **Keamanan Kredensial:** Tidak ada password, token, atau kunci `service_role` yang dicantumkan di sini.

---

## 1. Pemetaan Persona UAT (Inti PRD 5 Akun + Ekstensi Enterprise Lokal)

### A. 5 Akun Dasar Demo Akademik (`PI-HQ` — Diprovision via `scripts/provision_demo_users.mjs`)

| ID Persona | Nama / Karyawan Terkait | `profiles.role` | Membership Perusahaan | Role RBAC (`user_role_assignments`) | Cakupan (Scope) | Peran Utama dalam G15 |
|---|---|---|---|---|---|---|
| **P1 — HR / Legacy Admin** | Admin HR Demo *(tidak wajib tertaut karyawan)* | `admin` | `PI-HQ` (`company_admin`, default) | Legacy admin fallback + opsional `hr_manager` / `company_admin` pada `PI-HQ` | `company` (`PI-HQ`) | CRUD Karyawan, Organisasi, Pengaturan Kantor 24j, Shift & Jadwal, Kebijakan Cuti & Akrual, Approval tahap HR, Generate Draft Payroll, Analytics & CSV. |
| **P5 — Employee Biasa (Bawahan ENG)** | `PI-001` — Andi Pratama (`ENG`, `permanent`) | `employee` | `PI-HQ` (`member`, default) | `employee_self` (implisit) | Self (`PI-001`) | ESS Profil & Dokumen `SAMPLE`, Check-in/Check-out GPS+Kamera, Lihat Jadwal Shift, Ajukan Cuti (terpotong FEFO + Return/Resubmit), Lembur, Koreksi Absensi, Unduh PDF Payslip; uji tolak akses admin (`/403`) & cross-user. |
| **P6 — Employee / Penerima Delegasi (`OPS`)** | `PI-002` — Siti Rahmawati (`OPS`, `permanent`) | `employee` | `PI-HQ` (`member`, default) | `employee_self` + **Penerima Delegasi `leave.approve`** (sementara, scope `ENG`) dari `P4` | Self (`PI-002`) + Delegated (`ENG`) | Uji isolasi antar-karyawan terhadap `PI-001` (dokumen & slip gaji), uji kasus absensi *incomplete* Nov 2026, serta uji penuh **Delegasi** (`TC-M09-03`, `TC-M09-04`: aktif, kedaluwarsa, direvoke, anti re-delegasi). |
| **P4 — Department Manager (`ENG`)** | `PI-003` — Budi Santoso (`ENG`, `contract`) *(ditetapkan sebagai `manager_id` dari `PI-001`)* | `employee` | `PI-HQ` (`member`, default) | `department_manager` | `department` (`ENG` di `PI-HQ`) | Approval tahap Manajer (Cuti, Lembur, Koreksi Absensi) lewat `/employee/approvals`, melihat data `ENG` saja (terisolasi dari `OPS`/`FIN`), membuat & merevoke delegasi `leave.approve`, uji read-only `/admin/organization` & masking payroll di `/admin/group-dashboard`. |
| **P3 — Finance Approver (`FIN`)** | `PI-004` — Dewi Lestari (`FIN`, `intern`) *(uji non-admin RBAC murni)* | `employee` | `PI-HQ` (`member`, default) | `finance_approver` | `company` (`PI-HQ`) | Meninjau & memfinalisasi Payroll (`finalize_payroll`), menandai pembayaran simulasi (`mark_payroll_paid`), ekspor CSV `payroll_final` saja di `/admin/data`, serta **uji kunci isolasi PII**: `0` baris pada `employees`, `employee_documents`, `attendances`, dan `salary_components` karyawan lain (`DEF-G9.3-13`). |

> **Efisiensi 5 Akun PRD:** Dengan memetakan `P1`, `P3`, `P4`, `P5`, `P6` tepat ke **5 akun uji PRD** (`1 Admin + 4 Employee`), seluruh alur **G1–G13D** (termasuk Finance Approver PII isolation, Department Manager scope isolation, dan Delegation) dapat diuji **hanya dengan 5 akun uji resmi** tanpa melanggar batasan proyek!

### B. Persona Ekstensi Khusus Uji Multi-Company & Global Super Admin (Lokal `127.0.0.1` Saja)

| ID Persona | Deskripsi Akun Sintetis Lokal | `profiles.role` | Membership Perusahaan | Role RBAC (`user_role_assignments`) | Cakupan (Scope) | Peran Utama dalam G15 (`M10` & `M09`) |
|---|---|---|---|---|---|---|
| **P0 — Explicit Global Super Admin** | `super.e2e@peopleinsight.local` *(akun uji lokal terpisah dari legacy admin `P1`)* | `admin` | `PI-HQ` (`group_admin`) + otomatis `company_admin` saat membuat `PI-SG` | `super_admin` (`scope_type = 'global'`) | `global` | Membuat Grup `GRP-E2E` & Company B `PI-SG`, mengelola membership lintas perusahaan, menguji deaktivasi & **reaktivasi** `PI-SG`, memverifikasi `PI-HQ` tidak dapat dinonaktifkan (`TC-M10-01`, `TC-M10-07`). |
| **P7 — Company B Admin (`PI-SG`)** | `admin.sg.e2e@peopleinsight.local` *(karyawan aktif `SG-ADM` di `PI-SG`)* | `employee` | `PI-SG` (`company_admin`, default) — **bukan** anggota `PI-HQ` | `company_admin` | `company` (`PI-SG`) | Mengelola master data `PI-SG` menggunakan **kode identik** dengan `PI-HQ` (`DEF-G9.3-21`), memfinalisasi payroll `PI-SG` tanpa memengaruhi `PI-HQ` (`DEF-G9.3-15`), dan diuji gagal mengakses/berpindah ke `PI-HQ` (`TC-M10-02`, `TC-M10-03`). |
| **P8 — Company B Employee (`PI-SG`)** | `emp.sg.e2e@peopleinsight.local` *(karyawan aktif `SG-001` di `PI-SG`)* | `employee` | `PI-SG` (`member`, default) — **bukan** anggota `PI-HQ` | `employee_self` | Self (`SG-001` di `PI-SG`) | Mengajukan & resubmit izin standar `'permission'` yang terikat ketat ke `leave_types` milik `PI-SG` (`DEF-G9.3-20`), ditolak saat memakai kode khusus `PI-HQ`, dan terblokir otomatis saat `PI-SG` dinonaktifkan (`TC-M10-04`, `TC-M10-07`). |
| **P9 — Dual-Company Admin (`PI-HQ` & `PI-SG`)** | `dual.e2e@peopleinsight.local` *(karyawan aktif di `PI-HQ`)* | `employee` | `PI-HQ` (`company_admin`) **dan** `PI-SG` (`company_admin`) | `company_admin` pada `PI-HQ` & `company_admin` pada `PI-SG` | 2 perusahaan terpisah | Menguji **Company Switcher** pada `AppShell` (`switch_active_company`), pembersihan cache komponen UI saat berganti perusahaan, dan konsistensi konteks aktif (`TC-M10-02`). |

---

## 2. Matriks Akses Rute Frontend (`src/app/router.tsx`) per Persona

Legenda: **`ALLOW`** = Rute & menu tampil sesuai scope · **`SCOPED`** = Tampil terbatas pada departemen/perusahaan/fungsi spesifik · **`403`** = Menu tersembunyi & akses URL langsung diarahkan ke `/403` (serta RPC ditolak server).

| Rute Aplikasi | `P0` Super Admin | `P1` HR/Legacy Admin (`PI-HQ`) | `P3` Finance (`PI-HQ`) | `P4` Dept Mgr (`ENG`) | `P5` Employee (`PI-001`) | `P6` Delegate (`PI-002`) | `P7` Co B Admin (`PI-SG`) | `P8` Co B Emp (`SG-001`) |
|---|---|---|---|---|---|---|---|---|
| `/admin/dashboard` | `ALLOW` | `ALLOW` | `SCOPED` | `SCOPED` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/employees` | `ALLOW` | `ALLOW` | **`403`** *(PII)* | `SCOPED (ENG)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/documents` | `ALLOW` | `ALLOW` | **`403`** *(PII)* | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/organization` | `ALLOW` | `ALLOW` | `403` | `SCOPED (View)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/attendance` | `ALLOW` | `ALLOW` | **`403`** *(PII)* | `SCOPED (ENG)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/attendance-corrections` | `ALLOW` | `ALLOW` | `403` | `SCOPED (ENG)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/workforce-scheduling` | `ALLOW` | `ALLOW` | `403` | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/leaves` | `ALLOW` | `ALLOW` | `403` | `SCOPED (ENG)` | `403` | `SCOPED (Delegated)` | `SCOPED (PI-SG)` | `403` |
| `/admin/leave-management` | `ALLOW` | `ALLOW` | `403` | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/overtime` | `ALLOW` | `ALLOW` | `403` | `SCOPED (ENG)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/payroll` | `ALLOW` | `ALLOW` | **`ALLOW (Approve)`** | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/analytics` & `/admin/workforce-analytics` | `ALLOW` | `ALLOW` | `SCOPED` | `SCOPED (ENG)` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/data` | `ALLOW` | `ALLOW` | **`SCOPED (payroll_final CSV saja)`** | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/approval-workflows` & `/admin/approval-monitoring` | `ALLOW` | `ALLOW` | `SCOPED (Monitoring)` | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/access-control` | `ALLOW` | `ALLOW` | `403` | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/admin/companies` | `ALLOW (Create Group/Co)` | `SCOPED (View/Edit Co aktif)` | `403` | `403` | `403` | `403` | `SCOPED (Edit PI-SG saja)` | `403` |
| `/admin/group-dashboard` | `ALLOW (Full)` | `SCOPED (PI-GROUP)` | `SCOPED (PI-GROUP)` | **`SCOPED (Payroll Masked NULL)`** | `403` | `403` | `SCOPED (GRP-E2E)` | `403` |
| `/admin/settings` | `ALLOW` | `ALLOW` | `403` | `403` | `403` | `403` | `SCOPED (PI-SG)` | `403` |
| `/employee/*` (`dashboard`, `attendance`, `leaves`, `overtime`, `profile`, `payroll`, `approvals`, `settings`) | *(admin role)* | *(admin role)* | `ALLOW (Self)` | `ALLOW (Self + Mgr Inbox)` | `ALLOW (Self)` | `ALLOW (Self + Delegated Inbox)` | `ALLOW (Self PI-SG)` | `ALLOW (Self PI-SG)` |

---

## 3. Matriks Pengujian Keamanan Kritis Antar-Persona (Direct API / RLS Verification)

Untuk mencegah ketergantungan pada *route guard* frontend saja, setiap pengujian negatif di atas **wajib** diverifikasi juga melalui panggilan Supabase Client / PostgREST / RPC langsung:

| Uji Negatif Kritis | Pelaku | Target | Hasil Wajib di PostgreSQL |
|---|---|---|---|
| Baca `employees` / `employee_documents` / `attendances` / `salary_components` orang lain | `P3` (Finance) | `PI-001` (`P5`) | `0` baris (`RLS` — `DEF-G9.3-13`) |
| Unduh signed URL `employee-documents` atau `leave-evidence` milik rekan | `P6` (`PI-002`) | File `PI-001` (`P5`) | HTTP `400`/`403` Storage Policy ditolak |
| Setujui pengajuan cuti/lembur milik sendiri (*self-approval*) | `P4` atau `P5` | Request sendiri | `SELF_APPROVAL_FORBIDDEN` / `FORBIDDEN` |
| Proses delegasi setelah `valid_until` lewat atau sesudah direvoke | `P6` (Delegate) | Request `PI-001` | `FORBIDDEN` |
| Pindah perusahaan tanpa membership (`switch_active_company(PI-HQ)`) | `P7` (Co B Admin) | `PI-HQ` | `FORBIDDEN` |
| Mutasi gaji / karyawan / cuti lintas perusahaan | `P7` (Co B Admin) | `PI-001` (`PI-HQ`) | `FORBIDDEN` / `CROSS_COMPANY_FORBIDDEN` |
| Ajukan cuti memakai kode khusus perusahaan lain | `P8` (Co B Emp) | Kode custom `PI-HQ` | `VALIDATION_FAILED` (`DEF-G9.3-20`) |
| Eskalasi role sendiri (`admin_assign_user_role`) | `P5` / `P6` / `P8` | `super_admin` | `FORBIDDEN` |
| Bypass G13D lewat `UPDATE public.leave_requests` langsung | `P1` / direct SQL | Request ber-`approval_instance_id` | `USE_APPROVAL_ENGINE` |
