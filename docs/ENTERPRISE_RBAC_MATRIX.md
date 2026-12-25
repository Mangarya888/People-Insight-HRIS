# PeopleInsight HRIS 2.0 — Enterprise RBAC Matrix (G13A)

> **Status:** `IMPLEMENTED AT SOURCE-CODE LEVEL (G13C–G14)` — Termasuk aktivasi scope `'company'` dan gerbang isolasi tenant `can_access_company()` pada migrasi `0016`.
> **Jaminan Keamanan:** Semua evaluasi permission terjadi di PostgreSQL (`SECURITY DEFINER` + RLS), bukan hanya di React Router. `profiles.role` (`admin`/`employee`) dipertahankan sebagai lapisan dasar agar keamanan G1–G8 tidak melemah.

---

## 1. Hierarki Role Enterprise

| Rank | Kode Role | Nama Tampilan | Penjelasan & Batas Wewenang | Pemetaan ke `profiles.role` Lama |
|---|---|---|---|---|
| **100** | `super_admin` | Super Admin / Group Admin | Akses penuh lintas seluruh modul, RBAC, kebijakan global, dan seluruh perusahaan. | `'admin'` |
| **80** | `company_admin` | Admin Perusahaan | Akses administratif penuh untuk satu atau lebih `company_id` yang ditugaskan; tidak boleh mengubah role di atas rank 80. | `'admin'` |
| **70** | `hr_manager` | HR Manager | Mengelola master karyawan, organisasi, kebijakan cuti/shift/lembur, persetujuan HR, koreksi absensi, dan payroll (sesuai scope perusahaan/departemen). | `'admin'` (atau `'employee'` terbatas jika ditunjuk scoped HR di masa depan — direkomendasikan `'admin'` untuk admin UI) |
| **60** | `finance_approver` | Finance Approver | Meninjau dan menyetujui aspek finansial/payroll (tahap Finance pada lembur/payroll/reimbursement) serta membaca rekap biaya dalam scope; **tidak** dapat mengubah PII medis/dokumen KTP atau master organisasi. | `'employee'` atau `'admin'` (terisolasi via permission matrix) |
| **40** | `department_manager` | Manajer Departemen / Atasan | Menyetujui pengajuan bawahan (`solid_line`) serta melihat kehadiran/cakupan tim pada departemen dalam scope; **tidak** melihat gaji/komponen atau PII pribadi karyawan lain yang tidak relevan. | `'employee'` |
| **10** | `employee_self` | Karyawan (Self-Service) | Mengakses data diri, dokumen pribadi, absensi mandiri, pengajuan cuti/lembur/koreksi, dan slip gaji final milik sendiri. | `'employee'` |

---

## 2. Matriks Permission Berbasis Scope

Keterangan nilai:
- **G**: Global (semua perusahaan & departemen)
- **C**: Company-scoped (hanya perusahaan tempat role ditugaskan)
- **D**: Department / Unit-scoped (hanya departemen/cabang dalam assignment)
- **T**: Team-scoped (hanya bawahan langsung / yang di-assign)
- **S**: Self-only (milik `current_employee_id()` sendiri)
- **—**: Ditolak (*Denied*)

| Kode Permission | `super_admin` | `company_admin` | `hr_manager` | `finance_approver` | `department_manager` | `employee_self` |
|---|---|---|---|---|---|---|
| `org.company.manage` | **G** | C (read/config) | — | — | — | — |
| `org.structure.read` | **G** | **C** | **C** | **C** | **D** | **S** (struktur unit sendiri) |
| `org.structure.manage` | **G** | **C** | **C** | — | — | — |
| `employee.master.read_pii` | **G** | **C** | **C** | — | — | **S** |
| `employee.master.write` | **G** | **C** | **C** | — | — | — |
| `employee.assignment.manage` | **G** | **C** | **C** | — | — | — |
| `rbac.role.assign` | **G** | **C** (rank < 80) | — | — | — | — |
| `rbac.delegation.manage` | **G** | **C** | **D/C** | **C** (self-approval only) | **T** (approval delegation) | — |
| `attendance.self.record` | — | — | **S** (jika employee aktif) | **S** | **S** | **S** |
| `attendance.team.read` | **G** | **C** | **C** | — | **D / T** | — |
| `leave.policy.manage` | **G** | **C** | **C** | — | — | — |
| `leave.balance.adjust` | **G** | **C** | **C** | — | — | — |
| `leave.request.approve_mgr` | **G** | **C** | **C** | — | **T** | — |
| `leave.request.approve_hr` | **G** | **C** | **C** | — | — | — |
| `overtime.request.approve_fin` | **G** | **C** | — | **C** | — | — |
| `payroll.component.manage` | **G** | **C** | **C** | **C** (read) | — | — |
| `payroll.period.generate_finalize` | **G** | **C** | **C** | **C** (approve/finalize) | — | — |
| `payroll.payslip.read` | **G** | **C** | **C** | **C** | **S** | **S** |
| `analytics.enterprise.read` | **G** (Group) | **C** | **C** | **C** (cost/OT) | **D** (non-PII team) | **S** (`get_my_workforce_summary`) |

---

## 3. Resolusi Otorisasi di PostgreSQL (`G13C`)

Fungsi pembantu baru yang dirancang untuk RLS dan `SECURITY DEFINER` RPCs:

1. `public.has_permission(p_permission_code text, p_scope_type text DEFAULT 'global', p_scope_id uuid DEFAULT NULL) RETURNS boolean`
   - **Langkah 1:** Periksa apakah `auth.uid()` aktif. Jika `profiles.role = 'admin'` dan belum ada entri `user_role_assignments` sama sekali (mode transisi G1–G8), pertahankan perilaku kompatibel untuk `super_admin`/`hr_manager` agar admin eksisting tidak terkunci keluar.
   - **Langkah 2:** Evaluasi `user_role_assignments` aktif (`CURRENT_DATE BETWEEN effective_from AND COALESCE(effective_to, '9999-12-31')`) yang terhubung ke `role_permissions` → `permissions.code = p_permission_code`.
   - **Langkah 3:** Evaluasi scope hierarkis:
     - Assignment `global` mencakup semua `company`, `business_unit`, `department`, dan `branch`.
     - Assignment `company` mencakup semua `business_unit`, `department`, dan `branch` di bawah perusahaan tersebut.
     - Assignment `department` mencakup departemen tersebut dan sub-departemennya (jika kebijakan penurunan scope diaktifkan).
   - **Langkah 4:** Periksa `permission_delegations` aktif (`now() BETWEEN valid_from AND valid_until AND revoked_at IS NULL`) dimana `delegate_profile_id = auth.uid()`.
2. `public.get_my_permissions() RETURNS jsonb`
   - Dipanggil oleh frontend saat memuat sesi (bersama `get_my_session_context()`) hanya untuk menyembunyikan/menampilkan navigasi dan tombol UI — **bukan** sebagai pengganti guard server.

---

## 4. Aturan Keamanan Delegasi & Pencegahan Eskalasi Hak Akses

- **Anti Self-Elevation:** Tidak ada pengguna yang boleh menetapkan role dengan `hierarchy_rank >= rank milik sendiri` kecuali `super_admin`.
- **Anti Self-Approval Tetap Mutlak:** Meskipun pengguna menerima delegasi dari atasannya atau memegang permission `*.approve_*`, setiap RPC persetujuan tetap menolak apabila `requester_employee_id = current_employee_id()`.
- **Non-Transitive Delegation:** Penerima delegasi (`delegate_profile_id`) **tidak boleh** mendelegasikan ulang permission delegasi tersebut kepada pihak ketiga.
- **PII Isolation untuk Finance & Manager:** `finance_approver` berhak melihat rekap biaya lembur/payroll, tetapi **diblokir** dari `employee_documents` pribadi (KTP/Ijazah) dan foto selfie absensi (`attendance-photos`).
