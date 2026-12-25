# PeopleInsight Enterprise HRIS — G15-B.1 Payroll Security & Tenant Isolation Report

> **Tanggal Audit & Uji:** 20 Desember 2026 (`Asia/Makassar` / WITA)  
> **Lingkungan:** Supabase Lokal (`http://127.0.0.1:54321`) · PostgreSQL `17.12` (`127.0.0.1:54322`) · Migrasi `0001`–`0027` (`27/27`)  
> **Metode:** **`PASS AUTHENTICATED`** — seluruh 42 skenario dieksekusi dengan real Supabase Auth JWT + `ANON_KEY` (nol `service_role` bypass selama assertion), ditambah inspeksi katalog keamanan PostgreSQL & Chrome 159 route guard.

---

## 1. Katalog Keamanan PostgreSQL (`PASS LIVE DATABASE`)

| Kontrol Keamanan | Target | Hasil Aktual | Status |
|---|---|---|---|
| RLS Aktif pada Seluruh Tabel Bisnis (`public`) | `52/52` | **`52/52`** | **`PASS`** |
| Fungsi `SECURITY DEFINER` dengan `SET search_path = ''` | `100%` | **`147/147`** *(termasuk 2 fungsi trigger baru di `0027`)* | **`PASS`** |
| Pencabutan `EXECUTE` Helper & Trigger Internal (`PUBLIC`, `anon`, `authenticated`) | `100%` | Terverifikasi pada `prevent_finalized_payroll_period_mutation()` & `prevent_finalized_payroll_record_mutation()` | **`PASS`** |
| Bucket Storage Privat (`public = false`) | `4/4` | **`4/4`** (`employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`) | **`PASS`** |
| Constraint Invalid di Skema `public` | `0` | **`0`** | **`PASS`** |
| `service_role` / Secret di `src/` atau `.env.local` Terbaca | `0` | **`0`** (tidak ada secret diekspos, `.env.local` tidak diakses) | **`PASS`** |

---

## 2. Matriks Otorisasi 8 Persona & Pemisahan Tugas (`PASS AUTHENTICATED`)

Skrip eksekusi: `scratch/run_g15b1_auth_security_e2e.mjs` (**`42/42 PASSED, 0 FAILED`**).

| Persona | Peran & Perusahaan | `payroll.view/manage/approve` | `salary_components` (Other) | Mutasi Payroll RPC | Akses Slip & Tenant Isolation |
|---|---|---|---|---|---|
| **`P0`** | `super_admin` (Global) | `view, manage, approve` | Terotorisasi | Terotorisasi sesuai active company | Group Dashboard memisahkan `IDR` & `SGD` tanpa PII |
| **`P1`** | `company_admin` / legacy `admin` (`PI-HQ`) | `view, manage, approve` | Hanya `PI-HQ` (`5` baris) | Hanya `PI-HQ`; `finalize_payroll`/`mark_payroll_paid` pada `PI-SG` → **`FORBIDDEN`** | `0` baris `PI-SG` |
| **`P3`** | `finance_approver` (`PI-HQ`) | **`view, approve` (NO `manage`)** | **`0` baris** (`C1`) | `generate_payroll`, `update_payroll_draft`, `admin_set_salary_component` → **`FORBIDDEN`**; `approve`/`finalize`/`mark_payroll_paid` → **ALLOW** | Diblokir pada `attendance_summary` report & seluruh 4 bucket Storage privat (`C6_1`–`C6_4`) |
| **`P4`** | `department_manager` `ENG` (`PI-HQ`) | **(none)** | **`0` baris** (`D1`) | `generate_payroll`, `finalize_payroll` → **`FORBIDDEN`** (`D2`) | `0` periode, `0` record, `/admin/payroll` → `/403` |
| **`P5`** | `employee_self` (`PI-001`, `PI-HQ`) | `0` grant admin (ESS only) | **`0` baris** | Semua write RPC → **`FORBIDDEN`** (`D4`) | `0` slip saat `draft` (`D3`); pasca final hanya melihat slip sendiri (`Rp9.100.000`, `0` baris `PI-002`..`004`) |
| **`P6`** | `employee_self` (`PI-002`, `PI-HQ`) | `0` grant admin (ESS only) | **`0` baris** | Semua write RPC → **`FORBIDDEN`** | `/admin/payroll` → `/403`; tidak bisa membaca slip `PI-001` |
| **`P7`** | `company_admin` (`PI-SG`) | `view, manage, approve` (`PI-SG`) | Hanya `PI-SG` (`2` baris) | Self-salary `SG-ADM` → **`FORBIDDEN`** (`D5`); RPC pada `PI-HQ` → **`FORBIDDEN`** (`E7`) | `0` baris `PI-HQ`; sukses kelola `PI-SG` `SGD` penuh |
| **`P8`** | `employee_self` (`SG-001`, `PI-SG`) | `0` grant admin (ESS only) | **`0` baris** | Semua write RPC → **`FORBIDDEN`** | Hanya melihat slip final `SG-001` (`SGD 5.550`, `0` baris `SG-ADM`/`PI-HQ`) (`E6`) |
| **`P9`** | Dual-Company Admin (`PI-HQ` + `PI-SG`) | Terisolasi per `active_company_id` | Mengikuti `active_company_id` | Mengikuti `active_company_id` (`0027` `DEF-G15B1-06`) | Switch `PI-HQ ↔ PI-SG` memisahkan periode & cache (`E8` + Chrome J5) |

---

## 3. Verifikasi Direct Write, Storage, Delegation & Immutability

### 3.1 Direct PostgREST Write Blocking (`B1`–`B6`)
Seluruh percobaan `INSERT`, `UPDATE`, dan `DELETE` langsung via PostgREST terhadap `payroll_periods`, `payroll_records`, dan `salary_components` oleh `P1`, `P3`, `P4`, dan `P5` ditolak langsung oleh PostgreSQL: **`permission denied for table ...`** (`6/6 PASS`).

### 3.2 Isolasi 4 Private Storage Buckets bagi Finance Approver (`C6_1`–`C6_4` & `C7`)
Slip gaji PDF di PeopleInsight di-generate secara *on-demand* di sisi klien (`jsPDF`) dari snapshot server immutable `get_my_payslips()` sehingga tidak menyimpan berkas slip di bucket publik. Terhadap 4 bucket Storage privat eksisting (objek milik `PI-001`):
- `P3` (`finance_approver`) → `employee-documents/sample-ktp-v2.pdf`: **`Object not found`** (terblokir).
- `P3` (`finance_approver`) → `attendance-photos/sample-selfie-checkin.jpg`: **`Object not found`** (terblokir).
- `P3` (`finance_approver`) → `leave-evidence/sample-surat-dokter.pdf`: **`Object not found`** (terblokir).
- `P3` (`finance_approver`) → `correction-evidence/e2e-221759-corr.png`: **`Object not found`** (terblokir).
- Positive control `P5` (pemilik) → `employee-documents/sample-ktp-v2.pdf`: signed URL valid diterbitkan (`C7 PASS`).

### 3.3 Keamanan Delegasi & Anti-Self-Approval (`G1`–`G3` + SQL Acceptance)
- Delegasi sementara `payroll.approve` (`P3 -> P4` lingkup perusahaan `PI-HQ`) memberikan izin selama masa berlaku (`G2 PASS`).
- Segera setelah dicabut via `admin_revoke_permission_delegation`, `P4` kehilangan `payroll.approve` (`hasAfter = false`) dan pemanggilan `finalize_payroll` langsung ditolak **`FORBIDDEN`** (`G3 PASS`).
- Self-salary (`P7` pada `SG-ADM`) ditolak **`FORBIDDEN`** (`D5 PASS`), dan self-approval pada Enterprise Approval Engine ditolak **`SELF_APPROVAL_FORBIDDEN`** (terverifikasi pada `g15b1_payroll_e2e_acceptance.sql`).
- Percobaan lintas perusahaan dengan `p_idempotency_key` valid milik tenant lain ditolak **`CROSS_COMPANY_FORBIDDEN`** (`DEF-G15B1-08`, terverifikasi pada Concurrency SC6B).

---

## 4. Kesimpulan Keamanan

Seluruh kontrol keamanan multi-tenant, RBAC granular, separation of duties HR vs Finance, isolasi PII & Storage privat, anti-direct-write, anti-self-approval, dan immutability pasca-finalisasi berstatus **`PASS AUTHENTICATED` (`42/42`)** dan **`PASS LIVE DATABASE` (`147/147` `SECURITY DEFINER`, `52/52` RLS)**.
