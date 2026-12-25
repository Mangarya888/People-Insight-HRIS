# G15-B.4 — Core HR Audit Report (M01–M04 + EXP-1)

- **Milestone:** G15-B.4 (Batch 1)
- **Lingkungan:** Lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322`, entitas sintetis `GRP-E2E`, `PI-HQ`, `PI-SG`, persona `P0–P9`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy** (tidak menyentuh DB produksi maupun `.env.local`).
- **Migrasi:** [0030_g15b4_core_hr_lifecycle_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0030_g15b4_core_hr_lifecycle_hardening.sql) (aditif, backward-compatible penuh dengan `0001–0029`, catatan rollback tercantum di header komentar).

## 1. Ringkasan Audit & Perubahan Skema (M01–M04 + EXP-1)

| Area | Temuan Awal (Baseline `0001–0029`) | Remediasi Aditif (`0030`) | Status |
|---|---|---|---|
| **M01–M03 Relasi Karyawan (`employees`)** | `enforce_same_company_employee_links()` & trigger `trg_employees_same_company` hanya memeriksa `company_id`, `department_id`, `manager_id`; belum memeriksa `home_branch_id`, `job_position_id`, `job_grade_id` (`DEF-G15B4-02`). | Composite unique `uq_employees_id_company` pada `public.employees`; fungsi & trigger diperluas mencakup `home_branch_id`, `job_position_id`, dan `job_grade_id`. | **CLOSED** |
| **M02–M03 Penugasan (`employee_assignments`)** | `enforce_same_company_employee_assignments()` belum memvalidasi `job_position_id` dan `job_grade_id` lintas perusahaan (`DEF-G15B4-03`). | Trigger diperluas untuk menolak `job_position_id` / `job_grade_id` lintas perusahaan (`CROSS_COMPANY_FORBIDDEN`). | **CLOSED** |
| **EXP-1 Graf Core HR Bertanggal Efektif** | Belum ada lapisan `Person → Employee → Contract` dengan validitas `[valid_from, valid_to)` non-overlap & pemisahan headcount individu vs kontrak (`DEF-G15B4-04`). | Tabel `public.persons`, kolom aditif `employees.person_id`, tabel `public.employee_contracts` (composite FK `(employee_id, company_id)`, `CHECK (valid_to IS NULL OR valid_to > valid_from)`, GiST exclusion `ex_emp_contracts_no_overlap` untuk status `scheduled`/`active`), trigger `sync_employee_contract_links()`, serta RPC `get_group_workforce_headcount(date)`. Backfill idempoten: **7/7** `persons` & **7/7** `employee_contracts`. | **CLOSED** |
| **M04 Dokumen Privat (`employee_documents`)** | Belum ada trigger validasi traversal path, kesesuaian ekstensi–MIME, dan prefix pemilik `profile_id` (`DEF-G15B4-07`). | Trigger `enforce_employee_document_integrity()` menolak `..`, prefix `/`, `\`, mismatch ekstensi–MIME (`jpg`/`jpeg`, `png`, `pdf`), lintas perusahaan, serta folder prefix bukan `profile_id` pemilik. | **CLOSED** |

## 2. Bucket Storage Privat

| Bucket | Public | Batas Ukuran | MIME Diizinkan |
|---|---|---:|---|
| `attendance-photos` | `false` | `307200` B (300 KB) | `image/jpeg` |
| `correction-evidence` | `false` | `1048576` B (1 MB) | `image/jpeg`, `image/png`, `application/pdf` |
| `employee-documents` | `false` | `1048576` B (1 MB) | `image/jpeg`, `image/png`, `application/pdf` |
| `leave-evidence` | `false` | `1048576` B (1 MB) | `image/jpeg`, `image/png`, `application/pdf` |

**Total bucket privat:** **`4/4`** (tidak ada bucket publik).

## 3. Metrik Live DB Sebelum vs Sesudah `0030`

| Metrik | Sebelum (`0001–0029`) | Sesudah (`0001–0030`) |
|---|---:|---:|
| `supabase_migrations.schema_migrations` | `29` | **`30`** |
| Tabel `public` / RLS aktif | `54 / 54` | **`60 / 60`** |
| Fungsi `SECURITY DEFINER` / `search_path` aman | `160 / 160` | **`168 / 168`** |
| Storage bucket privat | `4 / 4` | **`4 / 4`** |
| Unvalidated constraints | `0` | **`0`** |

## 4. Bukti Verifikasi (`PASS LIVE DATABASE`)

File uji: [g15b4_core_hr_lifecycle_acceptance.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/tests/g15b4_core_hr_lifecycle_acceptance.sql) (dieksekusi dalam `BEGIN ... ROLLBACK` — nol polusi DB):
- **Total:** **`18/18 PASS`**
- Cakupan M01–M04 & EXP-1: `T01_EMP_CROSS_BRANCH`, `T02_EMP_CROSS_POS`, `T03_EMP_CROSS_GRADE`, `T04_ASSIGN_CROSS_POS`, `T05_ASSIGN_CROSS_GRADE`, `T06_CONTRACT_OVERLAP_REJECTED` (exclusion violation), `T07_HALF_OPEN_ADJACENT_REHIRE`, `T08_GROUP_HEADCOUNT_RPC` (`unique=6 contracts=6 emp_records=6 rehire=1`), `T15_DOC_TRAVERSAL_BLOCKED`, `T16_DOC_MIME_EXT_BLOCKED`, `T17_DOC_OWNER_SPOOF_BLOCKED`, `T18_DOC_VALID_ACCEPTED`.
- Cakupan EXP-2 & EXP-3 (`T09–T14`): lihat [G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md](G15_B4_EMPLOYEE_LIFECYCLE_REPORT.md).

## 5. Integrasi UI Core HR

- Slide-over drawer kanan `AdminEmployeesPage.tsx` menampilkan seksi **Timeline Kontrak Efektif (`EXP-1`)**, **Riwayat Penempatan**, dan **Status Lifecycle & Undangan (`EXP-3`)** dengan `.tabular-nums`, `StatusChip` berikon Lucide SVG, serta palet resmi **Prussian & Celadon**.
- `AdminDashboardPage.tsx` menampilkan metrik **Individu Unik Aktif vs Total Kontrak Aktif** dari `get_group_workforce_headcount`.
