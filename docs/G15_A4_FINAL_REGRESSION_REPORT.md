# PeopleInsight Enterprise HRIS — G15-A.4 Final Regression Report

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:28–21:33 WITA)  
> **Lingkungan:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Supabase Lokal (`http://127.0.0.1:54321`) · Docker Context `desktop-linux` · `linked_project = null` · Migrasi `0001`–`0025` · Rp0  
> **Status Regresi G15-A.4:** **`PARTIAL`** — Database Security Catalog (`0001`–`0025`), Frontend (`107/107`), Runtime Authenticated (`Section 6C`), Browser E2E (`25/25`), dan 2-Session Concurrency (`Section 6D`) **100% PASS**; namun **SQL Acceptance lulus `17/18` (`1/18 FAIL` pada `g14_multi_company_acceptance.sql:156`)** akibat bug SQL baru **`DEF-G15A-07` (P1)** pada `public.get_group_dashboard(uuid, uuid)` dari migrasi `0017`.

---

## 1. Section 6A — Regresi Database (`0001`–`0025`)

### A. Verifikasi Katalog Keamanan & Integritas (`PASS LIVE DATABASE`)

| Pemeriksaan Katalog PostgreSQL | Hasil Aktual | Klasifikasi |
|---|---|---|
| Migrasi terdaftar (`supabase_migrations.schema_migrations`) | **`25/25`** (`0001`–`0025`) | **`PASS LIVE DATABASE`** |
| Tabel schema `public` dengan RLS aktif | **`52/52`** | **`PASS LIVE DATABASE`** |
| Fungsi `SECURITY DEFINER` dengan `search_path` kosong | **`145/145`** | **`PASS LIVE DATABASE`** |
| Constraint tidak valid di schema `public` | **`0`** *(1 constraint internal berada di `realtime.messages` milik sistem Supabase)* | **`PASS LIVE DATABASE`** |
| Bucket Storage privat (`public = false`) | **`4/4`** (`0` publik) | **`PASS LIVE DATABASE`** |
| `GRANT`/`REVOKE` pada `get_attendance_correction_logs` & `get_overtime_approval_logs` | `anon_exec = f`, `public_exec = f`, `auth_exec = t` | **`PASS LIVE DATABASE`** |

### B. Eksekusi 18 Skrip SQL Acceptance (`17/18 PASS LIVE DATABASE`, `1/18 FAIL`)

| # | Skrip SQL (`supabase/tests/`) | Waktu | Status Aktual | Catatan |
|---|---|---:|---|---|
| 1 | `g1_rls_acceptance.sql` | 146ms | **`PASS LIVE DATABASE`** | — |
| 2 | `g2_rls_acceptance.sql` | 84ms | **`PASS LIVE DATABASE`** | — |
| 3 | `g3_rls_acceptance.sql` | 78ms | **`PASS LIVE DATABASE`** | — |
| 4 | `g4_rls_acceptance.sql` | 92ms | **`PASS LIVE DATABASE`** | — |
| 5 | `g5_rls_acceptance.sql` | 82ms | **`PASS LIVE DATABASE`** | — |
| 6 | `g6_manager_leave_acceptance.sql` | 161ms | **`PASS LIVE DATABASE`** | Pasca-perbaikan fixture P2 `DEF-G15A-08` (scope `employee_id` pada lookup HR review baris 251) |
| 7 | `g7_leave_policy_acceptance.sql` | 129ms | **`PASS LIVE DATABASE`** | — |
| 8 | `g8_attendance_corrections_acceptance.sql` | 80ms | **`PASS LIVE DATABASE`** | Termasuk assertion baru `get_attendance_correction_logs` (`DEF-G15A-03`) |
| 9 | `g8_overtime_acceptance.sql` | 115ms | **`PASS LIVE DATABASE`** | Termasuk assertion baru `get_overtime_approval_logs` (`DEF-G15A-04`) |
| 10 | `g8_scheduling_acceptance.sql` | 97ms | **`PASS LIVE DATABASE`** | — |
| 11 | `g8_workforce_analytics_acceptance.sql` | 98ms | **`PASS LIVE DATABASE`** | — |
| 12 | `g13b_organization_acceptance.sql` | 153ms | **`PASS LIVE DATABASE`** | — |
| 13 | `g13c_rbac_acceptance.sql` | 124ms | **`PASS LIVE DATABASE`** | — |
| 14 | `g13c2_operational_enforcement_acceptance.sql` | 536ms | **`PASS LIVE DATABASE`** | — |
| 15 | `g13c2_security_regression.sql` | 108ms | **`PASS LIVE DATABASE`** | — |
| 16 | `g13d_approval_acceptance.sql` | 181ms | **`PASS LIVE DATABASE`** | — |
| 17 | `g14_1_security_regression.sql` | 192ms | **`PASS LIVE DATABASE`** | — |
| 18 | `g14_multi_company_acceptance.sql` | 101ms | **`FAIL LIVE DATABASE`** | **Baris 156: `Test 4b failed: mixed currencies not segregated` — disebabkan bug SQL nyata `DEF-G15A-07` pada `public.get_group_dashboard` (`0017`) yang membuang perusahaan ber-payroll `draft` tanpa periode `finalized` dari `payroll_by_currency`. Tidak disembunyikan & menunggu persetujuan Migrasi `0026`.** |

---

## 2. Section 6B — Regresi Frontend (`PASS STATIC` & `PASS MOCKED UNIT TEST`)

| Perintah | Hasil Aktual | Klasifikasi Bukti |
|---|---|---|
| `npm run lint` | `0` error, `0` warning (`exit 0`) | **`PASS STATIC`** |
| `npm run typecheck` | `0` error (`exit 0`) | **`PASS STATIC`** |
| `npm run test` (Vitest `v3.2.7`) | **`22/22` file, `107/107` tes lulus** (`exit 0`) | **`PASS MOCKED UNIT TEST`** |
| `npm run build` | `tsc -b && vite build` (`12,27s`, `exit 0`) | **`PASS STATIC`** |

---

## 3. Section 6C — Uji Ulang Runtime Authenticated (`PASS AUTHENTICATED`)

Seluruh skenario dieksekusi melalui JWT `authenticated` nyata (`ANON_KEY`, nol `service_role` bypass) pada `http://127.0.0.1:54321`:

| Skenario Runtime | Hasil Aktual Live | Klasifikasi |
|---|---|---|
| `P1 listEmployees(PI-HQ)` + `!employees_department_id_fkey` | `5` baris: `PI-001(ENG), PI-002(OPS), PI-003(ENG), PI-004(FIN), PI-DUAL(ENG)` | **`PASS AUTHENTICATED`** |
| `P7 listEmployees(PI-SG)` | `2` baris: `SG-001(ENG-SG), SG-ADM(ENG-SG)` | **`PASS AUTHENTICATED`** |
| `P9` Company Switching `PI-HQ → PI-SG → PI-HQ` | Saat `PI-SG`: `SG-001, SG-ADM` (**`0` `PI-DUAL`**); kembali `PI-HQ`: `5` baris | **`PASS AUTHENTICATED`** |
| `P5 getMyProfile()` (`DEF-G15A-06`) | `PI-001 / dept=ENG` (`HTTP 200`) | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` (`2026-12-14`, `DEF-G15A-03`) | `P5 = 5` baris (`submitted→returned→resubmitted→approved→applied`), `P7 (PI-SG) = FORBIDDEN`, `P6 = FORBIDDEN` | **`PASS AUTHENTICATED`** |
| `get_overtime_approval_logs` (`2026-12-17`, `DEF-G15A-04`) | `P5 = 5` baris (`submitted→returned→resubmitted→approved→approved`), `P8 (PI-SG) = FORBIDDEN`, `P6 = FORBIDDEN` | **`PASS AUTHENTICATED`** |
| `P3` Finance PII Isolation | `salary_components` karyawan lain = `0` baris | **`PASS AUTHENTICATED`** |

---

## 4. Section 6D — Regresi Konkurensi 2-Sesi Pasca-Migrasi `0025` (`PASS LIVE DATABASE`)

Uji paralel 2 sesi `psql 19.0` terpisah (`Finance Approver` finalisasi payroll vs `HR Manager` approval koreksi absensi pada periode yang sama) terhadap sandbox terisolasi yang dibersihkan bedah:

- **Kunci Kanonik Terhitung:** `payroll:ca3832a5-f616-4f95-a438-181ea7da546a:2026-09-01` → `calc_hash = 895692139` (`classid = 0, objid = 895692139`).
- **Observasi Kernel `pg_locks`:**
  - `g15c_s1_finance_finalize`: `locktype = advisory`, `observed_classid = 0`, `observed_objid = 895692139`, `granted = t`, **`matches_canonical_payroll_key = t`** (`exit=0`, `finalized`, `1661ms`).
  - `g15c_s2_hr_correction`: `locktype = advisory`, `observed_classid = 0`, `observed_objid = 895692139`, `granted = f`, `wait_event = advisory`, **`matches_canonical_payroll_key = t`** (`exit=3`, `ERROR: PERIOD_FINALIZED`, `1360ms`).
- **Integritas Data Pasca-Pembersihan:** `PRE_BASELINE = 9|9|2|2|4|7|7|1|4|6|16|86|7` === `POST_BASELINE = 9|9|2|2|4|7|7|1|4|6|16|86|7` (`BASELINE_EXACT_MATCH = TRUE`, nol `db reset`, nol sisa sandbox).
