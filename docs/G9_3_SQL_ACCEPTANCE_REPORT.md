# G9.3 / G9.3F — SQL Acceptance & Regression Execution Report

> **Pembaruan Terakhir:** 20 Desember 2026 (G9.3F — Seluruh 18 Skrip Dieksekusi Live di PostgreSQL `17.12.0.009` Pasca-Migrasi `0023` dengan `ON_ERROR_STOP=1`)  
> **Ringkasan Aktual:** **`18/18 PASS` / `0/18 FAIL`** (seluruh skrip dibungkus `BEGIN ... ROLLBACK`, tanpa melemahkan satu pun assertion keamanan).

---

## Hasil Eksekusi Live Per Skrip (`18/18 PASS`)

| # | Skrip SQL | Status Live | Waktu | Cakupan Utama yang Terverifikasi |
|---|---|---|---|---|
| 1 | `g1_rls_acceptance.sql` | **`PASS`** | `177ms` | Foundation auth, department, employee master, isolasi RLS G1 |
| 2 | `g2_rls_acceptance.sql` | **`PASS`** | `94ms` | ESS profil, completeness, dokumen privat, versioning & verifikasi |
| 3 | `g3_rls_acceptance.sql` | **`PASS`** | `126ms` | Haversine geofence, validasi akhir pekan, konflik izin & pembatalan |
| 4 | `g4_rls_acceptance.sql` | **`PASS`** | `87ms` | Komponen gaji, payroll draft/final, imutabilitas pasca-final, T21 isolasi slip |
| 5 | `g5_rls_acceptance.sql` | **`PASS`** | `86ms` | ETL, analitik HR, laporan CSV & pembatasan akses |
| 6 | `g6_manager_leave_acceptance.sql` | **`PASS`** | `202ms` | Hierarki manajer, anti-siklus 2/3-node, 2-tahap approval, return/resubmit, eskalasi, log append-only |
| 7 | `g7_leave_policy_acceptance.sql` | **`PASS`** | `156ms` | Leave types dinamis, versi kebijakan, accrual idempoten, carry-forward, FEFO, historical as-of balance (`DEF-G9.3-10`), RLS |
| 8 | `g8_scheduling_acceptance.sql` | **`PASS`** | `122ms` | Shift normal/malam/fleksibel/paid break, rotasi 7-hari + day-off (`DEF-G9.3-11`), deteksi overlap, log jadwal imutabel |
| 9 | `g8_overtime_acceptance.sql` | **`PASS`** | `201ms` | Kebijakan lembur, verifikasi aktual, rounding 15m, holiday overnight rate, integrasi payroll & independensi `PERIOD_FINALIZED` (`DEF-G9.3-15`) |
| 10 | `g8_attendance_corrections_acceptance.sql` | **`PASS`** | `77ms` | Koreksi missing check-in & overnight check-out, duplikat diblokir, return/resubmit, log koreksi imutabel |
| 11 | `g8_workforce_analytics_acceptance.sql` | **`PASS`** | `112ms` | Analitik tenaga kerja (`DEF-G9.3-12`), jadwal kosong = `NULL`, pending OT dikecualikan, isolasi peran |
| 12 | `g13b_organization_acceptance.sql` | **`PASS`** | `156ms` | Business units, branches, departemen hierarkis, grades/positions, primary/secondary/acting assignment, anti-siklus reporting |
| 13 | `g13c_rbac_acceptance.sql` | **`PASS`** | `212ms` | Role dinamis, pewarisan scope BU/Dept/Branch, anti self-elevation, delegasi/cabut/kedaluwarsa, audit log (`DEF-G9.3-08`) |
| 14 | `g13c2_operational_enforcement_acceptance.sql` | **`PASS`** | `598ms` | 10 skenario penegakan RBAC operasional, isolasi Finance PII + **`salary_components = 0` (`DEF-G9.3-13`)**, delegasi manajer, separation of duties |
| 15 | `g13c2_security_regression.sql` | **`PASS`** | `140ms` | Hardening katalog (`142/142` `search_path=""`, RLS aktif, internal helper revoked), matriks 8-peran, matriks serangan delegasi |
| 16 | `g13d_approval_acceptance.sql` | **`PASS`** | `197ms` | Workflow v1/v2 snapshot, sequential & parallel approval groups, delegasi, eskalasi SLA, finalized payroll lock, kompatibilitas legacy |
| 17 | `g14_multi_company_acceptance.sql` | **`PASS`** | `141ms` | Multi-group/multi-company (IDR/SGD), FK trigger lintas perusahaan, cap legacy admin, group dashboard multi-mata-uang, revokasi & deaktivasi |
| 18 | `g14_1_security_regression.sql` | **`PASS`** | `206ms` | Seluruh 14 temuan `F01`–`F14` & 18 skenario audit multi-tenant G14.1, termasuk `F07` anti-delegasi lintas perusahaan (`DEF-G9.3-09`) |

---
## Pembaruan G9.3H Package B (2026-12-20)
Migrasi `0024_g9_3h_multi_company_master_data_hardening.sql` diterapkan lokal (24/24). DEF-G9.3-20, -21, -22 CLOSED. Hasil: 18/18 SQL PASS, 9/9 blok keamanan PASS, 5/5 konkurensi PASS, 101/101 unit test, build OK. Detail: [G9_3H_PACKAGE_B_REPORT.md](G9_3H_PACKAGE_B_REPORT.md).
