# G9.3 / G9.3F — Authenticated Security & Tenant Isolation Verification Report

> **Pembaruan Terakhir:** 20 Desember 2026 (G9.3F — **ACTUAL LIVE EXECUTION** pada PostgreSQL `17.12.0.009` Pasca-Migrasi `0023`)  
> **Prinsip Pengujian:** Seluruh 9 blok uji otorisasi dijalankan murni di bawah **`SET LOCAL ROLE authenticated`** dengan `request.jwt.claims` terpisah per persona (9 identitas sintetis, dibungkus `BEGIN; ... ROLLBACK;`). **Nol** substitusi `postgres` atau `service_role`.

---

## Hasil Verifikasi Live `authenticated` (`9/9` Blok Lulus 100% Tanpa Pengecualian)

| Blok Uji Live | Status Aktual PG 17.12 | Bukti Verifikasi `authenticated` |
|---|---|---|
| **BLOCK 1 — RLS Tenant Isolation, Co B Leave Policy & Payroll Independence** | **`PASS`** | Co B Admin berhasil menjalankan `admin_upsert_shift`, `admin_upsert_leave_type`, `admin_upsert_leave_policy`, dan `admin_assign_employee_leave_policy` (`DEF-G9.3-14`, `company_id = Co B`), lalu memfinalisasi payroll Co B. Co A tetap 100% bebas menjalankan `admin_set_salary_component`, `create_overtime_request`, dan `generate_payroll` (`DEF-G9.3-15`). Co A melihat **`0`** baris `employees`, `payroll_records`, dan `shifts` milik Co B. |
| **BLOCK 2 — Cross-Company Write Prevention** | **`PASS`** | Co A Admin gagal mengubah `shift` milik Co B (`CROSS_COMPANY_FORBIDDEN` — `0018` update guard) dan gagal memfinalisasi payroll Co B (`FORBIDDEN`). |
| **BLOCK 3 — RBAC Permission Enforcement** | **`PASS`** | Co A `company_admin` berhasil menjalankan `admin_upsert_department` pada perusahaannya (`DEF-G9.3-06`); karyawan biasa ditolak (`FORBIDDEN`). |
| **BLOCK 4 — Strict Finance PII & Master Salary Isolation (`DEF-G9.3-13`)** | **`PASS`** | Finance Approver melihat **`0`** karyawan lain pada `employees`, **`0`** baris pada `salary_components`, **`0`** `payroll_records` Co B, namun tetap dapat membaca `payroll_records` Co A, menjalankan `finalize_payroll`, dan `mark_payroll_paid`. |
| **BLOCK 5 — Storage Authorization (4 Private Buckets)** | **`PASS`** | Finance Approver (`0`) dan karyawan Co B (`0`) diblokir total dari 4 bucket privat milik karyawan Co A (`employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`); pemilik asli mengakses `4/4` objek miliknya. |
| **BLOCK 6 — Company Switching & Deactivation Isolation** | **`PASS`** | `switch_active_company(Co B)` oleh Co A Admin ditolak (`FORBIDDEN`); deaktivasi Co B oleh Super Admin segera mencabut `can_access_company(Co B) = false`. |
| **BLOCK 7 — Delegation Boundaries (`F07` / `DEF-G9.3-09`)** | **`PASS`** | Delegasi lintas perusahaan (`Mgr A → Emp B`) ditolak (`CROSS_COMPANY_FORBIDDEN`); delegasi sah (`Mgr A → Del A`) berhasil menyetujui izin tahap manajer; pasca-cabut izin langsung `false`. |
| **BLOCK 8 — Legacy Admin Compatibility & Tenant Cap (`F01`)** | **`PASS`** | Legacy admin (`profiles.role = 'admin'`, 0 RBAC row) tetap memegang akses penuh `PI-HQ` (`can_access_company = true`, `employee.manage = true`, baca `companies` via RLS = `1`), namun ditolak pada `'global'` (`false`) dan Co B (`false`). |
| **BLOCK 9 — Zero-Oracle Helper Isolation & Super Admin RLS (`DEF-G9.3-08`)** | **`PASS`** | Pemanggilan langsung `is_explicit_global_super_admin(uuid)` dan `profile_has_operational_direct_permission(...)` oleh `authenticated` ditolak (`42501 insufficient_privilege`); `is_current_user_super_admin()` mengembalikan `false` untuk legacy admin dan `true` untuk Super Admin (membaca seluruh perusahaan via RLS `>= 2`). |

---
## Pembaruan G9.3H Package B (2026-12-20)
Migrasi `0024_g9_3h_multi_company_master_data_hardening.sql` diterapkan lokal (24/24). DEF-G9.3-20, -21, -22 CLOSED. Hasil: 18/18 SQL PASS, 9/9 blok keamanan PASS, 5/5 konkurensi PASS, 101/101 unit test, build OK. Detail: [G9_3H_PACKAGE_B_REPORT.md](G9_3H_PACKAGE_B_REPORT.md).
