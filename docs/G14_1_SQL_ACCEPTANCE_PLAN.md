# G14.1 — Isolated Local PostgreSQL Acceptance Execution Plan (G9 Readiness)

> **PERINGATAN KRITIS:** **JANGAN PERNAH** menjalankan perintah di dokumen ini terhadap database **produksi** Supabase. Seluruh pengujian SQL wajib dijalankan hanya pada instance lokal terisolasi (Docker Desktop + Supabase CLI `supabase start` lokal, anggaran Rp0).

---

## 1. Prasyarat Lingkungan Lokal (Zero-Budget)

1. Pastikan Docker Desktop aktif dan `supabase --version` serta `psql --version` terverifikasi di terminal PowerShell.
2. Inisialisasi / nyalakan stack lokal terisolasi:
   ```powershell
   supabase start
   supabase status
   ```
3. Catat `DB URL` lokal (umumnya `postgresql://postgres:postgres@127.0.0.1:54322/postgres`) — pastikan host adalah `127.0.0.1` / `localhost`, **bukan** host cloud Supabase produksi.

---

## 2. Urutan Penerapan Migrasi Bersih (`0001` s.d. `0017`)

Jalankan `supabase db reset` (pada database lokal saja) atau terapkan berurutan via `psql -v ON_ERROR_STOP=1`:

1. `0001_g1_foundation.sql` — Foundation, profiles, departments, employees, office_locations.
2. `0002_g2_ess_documents.sql` — ESS & private document storage.
3. `0003_g3_attendance_leave.sql` — Attendance, geofence, leave requests.
4. `0004_g4_payroll.sql` — Salary components, payroll periods, immutable records.
5. `0005_g5_etl_analytics.sql` — ETL facts, HR analytics, CSV import/export.
6. `0006_manager_hierarchy_leave_approval.sql` — Manager hierarchy & multi-level leave approval.
7. `0007_advanced_leave_management.sql` — Leave policies, FEFO ledger, carry-forward, expiry.
8. `0008_g8_shifts_scheduling.sql` — Shifts, templates, schedules, overnight check-out.
9. `0009_g8_overtime.sql` — Overtime policies, requests, payroll integration.
10. `0010_g8_attendance_corrections.sql` — Attendance correction workflow & evidence.
11. `0011_g8_workforce_analytics.sql` — Workforce analytics & operational metrics.
12. `0012_g13b_organization_structure.sql` — Business units, branches, grades, positions, assignments, reporting lines.
13. `0013_g13c_advanced_rbac.sql` — Dynamic roles, permissions, delegations, RBAC audit log.
14. `0014_g13c_operational_enforcement.sql` — Operational RBAC enforcement & Finance PII isolation.
15. `0015_g13d_enterprise_approval_engine.sql` — Configurable versioned Enterprise Approval Engine.
16. `0016_g14_multi_company_management.sql` — Multi-company groups, companies, memberships, deterministic `PI-HQ` backfill.
17. `0017_g14_1_tenant_isolation_hardening.sql` — **G14.1 Tenant Isolation Hardening (F01–F14)**.

---

## 3. Urutan Eksekusi Suite Uji Penerimaan & Regresi SQL

Seluruh skrip di `supabase/tests/` dibungkus `BEGIN; ... ROLLBACK;` sehingga aman dan idempoten pada DB lokal:

| Urutan | Skrip SQL | Fokus Validasi |
|---|---|---|
| 1 | `g1_foundation_rls_acceptance.sql` s.d. `g6_manager_leave_acceptance.sql` | Regresi penuh Core HRIS G1–G6 pada default `PI-HQ` |
| 2 | `g7_leave_policy_acceptance.sql` | FEFO ledger, reversal, carry-forward, accrual idempotency |
| 3 | `g8_scheduling_acceptance.sql`, `g8_overtime_acceptance.sql`, `g8_attendance_corrections_acceptance.sql`, `g8_workforce_analytics_acceptance.sql` | Shift overnight, lembur + payroll lock, koreksi absensi, analitik SDM |
| 4 | `g13b_organization_acceptance.sql` | Struktur organisasi, anti-siklus solid/dotted, histori payroll final |
| 5 | `g13c_rbac_acceptance.sql`, `g13c2_operational_enforcement_acceptance.sql`, `g13c2_security_regression.sql` | RBAC, delegasi non-transitif, isolasi Finance PII |
| 6 | `g13d_approval_acceptance.sql` | Workflow berversi, paralel/sekuensial, SLA escalation, SoD |
| 7 | `g14_multi_company_acceptance.sql` | Multi-company dasar, pemisahan mata uang, pencabutan membership |
| 8 | **`g14_1_security_regression.sql`** | **Seluruh 14 temuan F01–F14 & 18 skenario audit multi-tenant** |

---

## 4. Protokol Uji Konkurensi 2 Sesi PostgreSQL

Jalankan dua sesi `psql` paralel pada DB lokal untuk memverifikasi *locking* deterministik:
1. **Konkurensi Payroll Multi-Company:** Sesi A menjalankan `generate_payroll` untuk Company A sementara Sesi B menjalankan `generate_payroll` untuk Company B pada bulan yang sama → keduanya sukses independen (kunci advisory per `company_id`).
2. **Konkurensi Approval Engine:** Dua approver paralel / retry simultan memanggil `process_approval_action` pada `instance_id` yang sama → satu berhasil, retry dengan `idempotency_key` sama mengembalikan snapshot identik tanpa keputusan ganda.
3. **Konkurensi Switch + Deaktivasi Perusahaan:** Sesi A menonaktifkan Company B saat Sesi B memanggil `switch_active_company(Co B)` → Sesi B ditolak `FORBIDDEN` dan `active_company_id` dibersihkan.
4. **Konkurensi Siklus Manajer / Hierarki:** Dua sesi memperbarui `employees.manager_id` membentuk siklus A→B & B→A → advisory lock serial mencegah siklus.

---

## 5. Kriteria Lulus Gerbang Integrasi (Go / No-Go)

- 17/17 migrasi (`0001`–`0017`) diterapkan dari nol tanpa error dan tanpa modifikasi data historis.
- 100% skrip acceptance & `g14_1_security_regression.sql` keluar dengan `exit 0` (`ROLLBACK` bersih).
- Seluruh 4 skenario konkurensi 2 sesi terbukti tanpa deadlock, duplikasi, atau kebocoran lintas tenant.
- Verifikasi manual 5 akun demo di browser lokal membuktikan tidak ada regresi pada G1–G8.
