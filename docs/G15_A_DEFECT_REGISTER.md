# PeopleInsight Enterprise HRIS — G15-A Defect Register (FINAL — G15-A COMPLETE)

> **Pembaruan Terakhir:** 20 Desember 2026, ~21:55 WITA (`+08:00`)  
> **Lingkungan Pengujian:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Migrasi `0001`–`0026` (`26/26`)  
> **Kebijakan Migrasi:** Migrasi `0001`–`0025` **TIDAK DIUBAH**. Migrasi **`0026`** diterapkan sesuai otorisasi pemilik (G15-A.5). Tidak ada migrasi `0027`.

---

## 1. Ringkasan Lengkap Defect & Blocker G15-A (`10/10 CLOSED`, `0 OPEN`)

| ID | Severitas | Kategori | Modul | Lokasi File / Fungsi | Status |
|---|---|---|---|---|---|
| **DEF-G15A-01** | P2 | Test Fixture | SQL Acceptance Suite (`G8`, `G13C.2`) | 4 file `supabase/tests/g8_*` & `g13c2_operational_enforcement_acceptance.sql` | **`CLOSED`** |
| **DEF-G15A-02** | P2 | Test Fixture | SQL Acceptance Suite (`G14`) | `supabase/tests/g14_multi_company_acceptance.sql` | **`CLOSED`** |
| **DEF-G15A-03** | **P1** | Runtime SQL Bug | Attendance Correction (`G15.2`) | `public.get_attendance_correction_logs(uuid)` (`0014`:3229 → ditutup **`0025`**) | **`CLOSED`** *(G15-A.1 + Browser E2E)* |
| **DEF-G15A-04** | **P1** | Runtime SQL Bug | Overtime Management (`G15.3`) | `public.get_overtime_approval_logs(uuid)` (`0014`:5109 → ditutup **`0025`**) | **`CLOSED`** *(G15-A.1 + Browser E2E)* |
| **DEF-G15A-05** | P3 | Frontend Isolation | Employee List / Company Switcher | `src/features/employees/employeeService.ts`, `ProtectedRoute.tsx`, 7 halaman admin | **`CLOSED`** *(G15-A.2 + 6 Unit Tests + Browser E2E)* |
| **BLK-G15A-01** | Env Blocker | Tooling / Browser | Browser E2E & Visual QA (Section 8) | Chrome remote debugging (`127.0.0.1:9222`, profil uji terpisah) | **`CLOSED`** *(G15-A.3/A.5: Chrome 159, 28 PNG)* |
| **DEF-G15A-06** | **P1** | Frontend PostgREST Embed Bug | Employee List & ESS Profile | `src/features/employees/employeeService.ts`:33 & `src/features/ess/essService.ts`:19 (`PGRST201`) | **`CLOSED`** *(G15-A.2/A.3: `!employees_department_id_fkey`, `14/14` HTTP 200)* |
| **DEF-G15A-08** | P2 | Test Fixture | SQL Acceptance Suite (`G6`) | `supabase/tests/g6_manager_leave_acceptance.sql`:251 (unscoped `LIMIT 1`) | **`CLOSED`** *(G15-A.4: `PASS LIVE DATABASE`)* |
| **DEF-G15A-07** | **P1** | Runtime SQL Bug | Group Dashboard (`G14.1` / `0017`) | `public.get_group_dashboard(uuid, uuid)` (`0017` → ditutup **`0026`**) | **`CLOSED`** *(G15-A.5: `18/18` SQL + Chrome IDR/SGD)* |
| **DEF-G15A-09** | P3 | Kosmetik Visual | Avatar Initials (`format.ts`) | `src/lib/format.ts` (`getInitials()`) | **`CLOSED`** *(G15-A.5: 15 Unit Tests + Chrome `RM`/`DL`/`ET`)* |

---

## 2. Detail Defect Tertutup Pasca G15-A.1–A.4

### DEF-G15A-03 & DEF-G15A-04 — **`CLOSED` (G15-A.1)**
- **Perbaikan:** Diterapkan migrasi aditif `supabase/migrations/0025_g15a_fix_approval_log_rpc_ambiguity.sql` (`CREATE OR REPLACE FUNCTION` dengan alias eksplisit `acr.id` dan `o.id` + penjagaan `public.can_access_company(v_req.company_id)`).
- **Bukti Penutupan:** Idempoten 2× pada PG `17.12` (`25/25` migrasi, `145/145` `SECURITY DEFINER`, `proacl` identik), `16/16 PASS AUTHENTICATED` lintas 7 persona (`P5`/`P4`/`P1`/`P3`/`P6`/`P7`/`P8`), `g8_attendance_corrections_acceptance.sql` & `g8_overtime_acceptance.sql` `PASS LIVE DATABASE`, dan modal `Linimasa Koreksi` + `Linimasa Lembur` lulus **`PASS BROWSER E2E`** di Chrome 159. Detail: [G15_A1_DATABASE_REMEDIATION_REPORT.md](G15_A1_DATABASE_REMEDIATION_REPORT.md).

### DEF-G15A-05 — **`CLOSED` (G15-A.2)**
- **Perbaikan:** `listEmployees(companyId?: string | null)` menambahkan proyeksi `company_id` dan `.eq('company_id', normalizedCompanyId)`; seluruh 7 pemanggil meneruskan `activeCompanyId`; `ProtectedRoute.tsx` me-remount `<Outlet key={`${activeCompanyId}-${companySwitchNonce}`} />`.
- **Bukti Penutupan:** `6/6` tes baru `tests/unit/g15a2-employee-company-isolation.test.tsx` (`107/107` total), `PASS AUTHENTICATED` (`P9` `PI-SG` = `2` baris, `0` `PI-DUAL`), dan **`PASS BROWSER E2E`** Chrome 159 (`13_p9_switcher_hq` `5` karyawan → `14_p9_switcher_sg` `2` karyawan, nol stale cache). Detail: [G15_A2_FRONTEND_REMEDIATION_REPORT.md](G15_A2_FRONTEND_REMEDIATION_REPORT.md).

### BLK-G15A-01 — **`CLOSED` (G15-A.3)**
- **Penyelesaian:** Meluncurkan Google Chrome `159.0.8154.112` lokal pada port `127.0.0.1:9222` dengan profil uji terpisah (`scratch/chrome-e2e-profile`) terhadap Vite lokal (`127.0.0.1:5173` → `127.0.0.1:54321`). `25/25` Browser E2E PASS + `22` PNG Visual QA lintas `1440`/`1280`/`768`/`390` px. Detail: [G15_A3_BROWSER_E2E_REPORT.md](G15_A3_BROWSER_E2E_REPORT.md) & [G15_A3_VISUAL_QA_REPORT.md](G15_A3_VISUAL_QA_REPORT.md).

### DEF-G15A-06 — **`CLOSED` (Temuan Baru P1 Frontend saat Browser E2E)**
- **Defect ID:** `DEF-G15A-06`
- **Severity:** **`P1`** (Memblokir `/admin/employees`, `/admin/dashboard`, `/employee/profile`, dll. terhadap live PostgREST)
- **Module:** Employee Management & ESS Profile
- **File / Function:** `src/features/employees/employeeService.ts:33` (`listEmployees`) & `src/features/ess/essService.ts:19` (`getMyProfile`)
- **Reproduction Steps:** Login sebagai `P1` atau `P5` di browser nyata → buka `/admin/employees` atau `/employee/profile` terhadap live PostgREST (`0001`–`0025`).
- **Expected:** `HTTP 200` mengembalikan data karyawan beserta relasi `department`.
- **Actual (Sebelum Fix):** `HTTP 300 Multiple Choices` (`PGRST201: Could not embed because more than one relationship was found for 'employees' and 'departments'`).
- **Root Cause:** Migrasi `0012` menambahkan FK kedua `departments_head_employee_id_fkey` antara `departments` dan `employees`, sementara kedua service masih menggunakan embed tanpa nama FK (`department:departments(...)`).
- **Fix & Bukti Penutupan:** Diperbaiki menjadi `department:departments!employees_department_id_fkey(id, code, name)` di kedua file (nol migrasi DB), diaudit pada seluruh `14/14` query embed (`14/14 HTTP 200`), dikunci di `tests/unit/g15a2-employee-company-isolation.test.tsx`, dan terverifikasi live pada Chrome 159 (`P1`, `P5`, `P7`, `P9`).
- **Status:** **`CLOSED`**.

### DEF-G15A-08 — **`CLOSED` (Temuan Fixture P2 saat G15-A.4)**
- **Defect ID:** `DEF-G15A-08`
- **Severity:** `P2` (Test Fixture Defect)
- **Module:** SQL Acceptance Suite (`G6 Manager Leave`)
- **File / Function:** `supabase/tests/g6_manager_leave_acceptance.sql:251`
- **Root Cause:** Query `SELECT id INTO v_lr_id FROM public.leave_requests WHERE approval_stage = 'hr' AND status = 'pending' LIMIT 1;` tanpa filter `employee_id` mengambil pengajuan persisten `PI-001` (`C5 FEFO race B`, sisa saldo 2 hari) sehingga memicu `INSUFFICIENT_LEAVE_BALANCE` bukan milik karyawan uji `33333333-...`.
- **Fix & Bukti Penutupan:** Ditambahkan filter `JOIN public.employees e ON e.id = lr.employee_id WHERE e.profile_id = '33333333-3333-3333-3333-333333333333'::uuid`; `g6_manager_leave_acceptance.sql` kembali **`PASS LIVE DATABASE`**.
- **Status:** **`CLOSED`**.

---

## 3. Detail Penutupan Defect Terakhir pada G15-A.5 (`DEF-G15A-07` & `DEF-G15A-09` — `CLOSED`)

### DEF-G15A-07 — **`CLOSED` (G15-A.5 — Migrasi `0026`)**
- **Defect ID:** `DEF-G15A-07`
- **Severity:** **`P1`**
- **Module:** Group Management Dashboard (`G14` / `G14.1`)
- **File / Function:** `public.get_group_dashboard(p_group_id uuid, p_company_id uuid)` (`0017` → ditutup di `supabase/migrations/0026_g15a_fix_group_dashboard_draft_payroll_currency.sql`)
- **Root Cause:** Filter `AND (pr.id IS NULL OR pp.id IS NOT NULL)` pasca `LEFT JOIN payroll_records` mengeliminasi perusahaan yang hanya memiliki payroll `draft` (`pr.id IS NOT NULL` & `pp.id IS NULL`) dari `GROUP BY c.currency`.
- **Fix & Bukti Penutupan:** Diterapkan `0026_g15a_fix_group_dashboard_draft_payroll_currency.sql` (`LEFT JOIN LATERAL` terisolasi per `company_id` & `status = 'finalized'`, idempoten 2×, `26/26` migrasi, `145/145` `SECURITY DEFINER`, `proacl` identik). Terverifikasi via: (a) Test `4c`–`4f` (Draft, Finalized, Paid, Mixed) & **`18/18 PASS LIVE DATABASE`**, (b) **`PASS AUTHENTICATED`** lintas `P0`/`P1`/`P3`/`P4`/`P5`/`P7`/`P9` (`currencies=[IDR(co=1,net=0), SGD(co=1,net=0)]`, masking `P4`, `0` PII), dan (c) **`PASS BROWSER E2E`** Chrome 159 (`g15a5_group_dashboard_1280px.png` menampilkan kartu `IDR` & `SGD` berdampingan + filter perusahaan akurat). Detail: [G15_A5_DATABASE_REMEDIATION_REPORT.md](G15_A5_DATABASE_REMEDIATION_REPORT.md).
- **Status:** **`CLOSED`**.

---

### DEF-G15A-09 — **`CLOSED` (G15-A.5 — Frontend Polish)**
- **Defect ID:** `DEF-G15A-09`
- **Severity:** `P3`
- **Module:** Shared Format Utility (`src/lib/format.ts`)
- **File / Function:** `getInitials(fullName)`
- **Fix & Bukti Penutupan:** Normalisasi menghapus anotasi kurung `(...)`/`[...]` & tanda baca tepi tanpa memutasi string asli, dengan fallback aman untuk nama 1 kata, hanya kurung, kosong, dan `null`/`undefined`. Lulus `15` assertion unit test baru di `tests/unit/format.test.ts` (`108/108` total) dan terverifikasi visual di Chrome 159 (`g15a5_p9_initials_hq_1440px.png` → **`RM`**; `g15a5_p9_initials_sg_1440px.png` → **`DL`**, **`ET`**). Detail: [G15_A5_FRONTEND_POLISH_REPORT.md](G15_A5_FRONTEND_POLISH_REPORT.md).
- **Status:** **`CLOSED`**.
