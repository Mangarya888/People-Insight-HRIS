# PeopleInsight Enterprise HRIS — G15-B.1 Payroll Management Audit Report

> **Tanggal Audit:** 20 Desember 2026 (`Asia/Makassar` / WITA)  
> **Lingkungan Audit:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Supabase Lokal (`127.0.0.1:54321`) · Docker Context `desktop-linux` · Migrasi Baseline `0001`–`0026` → Remediasi `0027` · Anggaran `Rp0`  
> **Batasan Keamanan:** Nol akses produksi, nol pembacaan `.env.local`, nol deployment, nol penghapusan volume Docker.

---

## 1. Ringkasan Eksekutif

Audit mendalam dilakukan secara paralel terhadap **kode sumber aktual** (`supabase/migrations/0001`–`0026`, `src/features/payroll/*`, `src/features/analytics/AdminAnalyticsPage.tsx`, `src/features/approvals/*`), **katalog runtime PostgreSQL `17.12`**, serta **kontrak produk otoritatif** (`docs/PRD_PeopleInsight.md` M07 `PAY-01`–`PAY-07` & `AGENTS.md`).

Audit menemukan **8 celah teknis & fungsional nyata** (4 P1, 2 P2, 1 P3, plus 1 P1 konkurensi idempotensi & 2 temuan Visual QA selama pengujian browser Chrome 159 — total **10 temuan** yang seluruhnya telah ditutup pada G15-B.1) dan mengonfirmasi kepatuhan ketat terhadap batasan non-regulasi akademik (`OUT OF SCOPE / PROHIBITED BY PRD`).

---

## 2. Verifikasi Baseline Pra-Audit (`PASS LIVE DATABASE`)

| Komponen | Hasil Aktual Terverifikasi |
|---|---|
| Docker Context & Project Link | `desktop-linux`, `linked_project = null` (100% lokal `127.0.0.1`) |
| Migrasi Terpasang | `26/26` (`0001`–`0026`), setelah G15-B.1 menjadi `27/27` (`0001`–`0027`) |
| RLS Coverage | `52/52` tabel di skema `public` mengaktifkan RLS |
| `SECURITY DEFINER` Hardening | `145/145` (baseline `0026`) → `147/147` (pasca `0027`) seluruhnya menetapkan `SET search_path = ''` |
| Bucket Storage Privat | `4/4` privat (`employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`) |
| Data Payroll Baseline Lokal | `PI-HQ` (`IDR`): 1 periode `2026-11-01` (`draft`, `4` karyawan eligible, `gross=28.100.000`, `net=28.100.000`, `5` komponen gaji); `PI-SG` (`SGD`): `2` karyawan aktif (`SG-001`, `SG-ADM`) dengan `2` komponen gaji |
| Workflow Persetujuan Payroll | `payroll_default` v1 (`module_type = 'payroll'`, `scope_type = 'global'`, langkah 1: `finance` — `Persetujuan Finance Approver`) |

---

## 3. Gap Analysis terhadap Spesifikasi PRD M07 (`PAY-01`–`PAY-07`) & Target G15-B.1

### 3.1 Cakupan yang Wajib Diimplementasikan & Diperkeras

| Area | Kondisi Baseline (`0001`–`0026`) | Temuan Audit & Risiko | Remediasi G15-B.1 |
|---|---|---|---|
| **Locking & Concurrency** | `finalize_payroll`, `update_payroll_draft`, `mark_payroll_paid` mengunci baris `FOR UPDATE` sebelum advisory lock; `admin_set_salary_component` hanya mengunci `p_effective_from` (bukan periode aktif `>= p_effective_from`). | **`DEF-G15B1-01` (P1):** Potensi deadlock AB-BA dan race condition antara `finalize_payroll` bulan `2026-11` vs `admin_set_salary_component` efektif `2026-01`. | Migrasi `0027`: urutan lock kanonik (`advisory lock` → `payroll_periods FOR UPDATE` → `payroll_records FOR UPDATE ORDER BY employee_id ASC`) + lock multi-periode menaik di `admin_set_salary_component`. |
| **PAY-05 Finalize Revalidation** | `finalize_payroll` hanya mengulang rekap absensi & lembur, tidak menyinkronkan ulang `salary_components` terbaru bila diubah sebelum finalisasi. | **`DEF-G15B1-02` (P1):** Melanggar kontrak PRD `PAY-05` ("revalidasi komponen, rekap dan formula dalam satu transaksi"). | Migrasi `0027`: `finalize_payroll` menyinkronkan ulang `base_salary`, `fixed_allowance`, `meal_rate` dari `salary_components` scoped perusahaan sambil mempertahankan edit manual `overtime_manual_adjustment`, `bonus`, `deduction`. |
| **Enterprise Approval Engine Integration** | `submit_approval_instance('payroll', ...)` menautkan `approval_instance_id`, tetapi `finalize_payroll` tidak memblokir periode yang masih `pending`/`returned`/`rejected`, `process_approval_action` tidak otomatis memfinalisasi payroll saat `approved`, dan UI admin tidak punya tombol submit/riwayat approval. | **`DEF-G15B1-03` (P1):** Workflow Enterprise Approval payroll terputus antara engine `G13D` dan status `payroll_periods`. | Migrasi `0027` + `AdminPayrollPage.tsx`: blokir `finalize_payroll` (`APPROVAL_REQUIRED`), blokir edit/regenerate saat `pending` (`INVALID_STATUS`), auto-finalisasi atomik di `process_approval_action`, serta tombol `Ajukan persetujuan` & panel `Riwayat Enterprise Approval` di UI. |
| **Immutability Enforcement (Defense-in-Depth)** | Immutability final payroll hanya bergantung pada pengecekan di dalam RPC. | **`DEF-G15B1-04` (P1):** Tidak ada trigger `BEFORE UPDATE` tingkat tabel yang menolak mutasi langsung/reopen atau rollback `paid -> unpaid`. | Migrasi `0027`: trigger `trg_payroll_periods_immutable_final` dan `trg_payroll_records_immutable_final` (fungsi `SECURITY DEFINER`, `REVOKE ALL` dari `PUBLIC`/`anon`/`authenticated`). |
| **Multi-Company Currency & UI Completeness** | `AdminPayrollPage`, `EmployeePayrollPage`, `payslipPdf.ts`, dan `AdminAnalyticsPage` hardcode `formatIDR()` (`Rp`), tidak punya KPI tunjangan/potongan, ringkasan per departemen, pencarian/filter/paginasi, dialog konfirmasi regenerate `PAY-04`, maupun pratinjau PDF dalam aplikasi. | **`DEF-G15B1-05` (P2) & `DEF-G15B1-07` (P3):** `PI-SG` (`SGD`) tampil salah dengan simbol `Rp`; UX operasional belum memadai untuk skala enterprise. | `formatCurrency()`/`formatCurrencyCompact()` (`IDR`/`SGD`), KPI lengkap, Ringkasan per Departemen, Search/Filter/Pagination, Modal Konfirmasi `PAY-04`, Validasi Klien, serta Modal Pratinjau PDF + Unduh PDF dinamis. |
| **Active-Company Boundary Parity** | `admin_set_salary_component`, `update_payroll_draft`, dan `mark_payroll_paid` memeriksa `can_access_company()` tetapi belum menegakkan `company_id = current_active_company_id()`. | **`DEF-G15B1-06` (P2):** Admin multi-perusahaan (`P9`) secara teoritis dapat memanggil RPC lintas konteks perusahaan aktif. | Migrasi `0027`: verifikasi `company_id = public.current_active_company_id()` secara seragam pada seluruh RPC mutasi payroll. |
| **Concurrent Idempotency Race (`G13D`)** | `submit_approval_instance` & `process_approval_action` hanya memeriksa `idempotency_key` sebelum advisory lock dan belum memeriksa `can_access_company()` sebelum mengembalikan baris idempoten. | **`DEF-G15B1-08` (P1 — Ditemukan saat live concurrency test SC6):** Retry paralel memicu `PERIOD_FINALIZED`/`DUPLICATE_APPROVAL_INSTANCE` palsu alih-alih pengembalian idempoten. | Migrasi `0027`: double-checked idempotency setelah advisory lock + gerbang `CROSS_COMPANY_FORBIDDEN` pada keduanya. |
| **Visual QA (`1280px` & Finance Finalized View)** | Grid KPI `lg:grid-cols-5` memotong angka `Rp28.350.000` di lebar `1280px`; kontainer toolbar kosong terlihat untuk `Finance Approver` saat periode sudah `finalized`. | **`DEF-G15B1-09` (P2) & `DEF-G15B1-10` (P3 — Ditemukan saat Chrome 159 Visual QA).** | `AdminPayrollPage.tsx`: grid KPI `sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5` + sembunyikan toolbar kosong untuk Finance saat `finalized`. |

---

### 3.2 Batasan Produk Eksplisit (`OUT OF SCOPE / PROHIBITED BY PRD`)

Sesuai `AGENTS.md` dan `docs/PRD_PeopleInsight.md` Bagian 2 & M07, komponen berikut **secara eksplisit DILARANG / DI LUAR CAKUPAN** proyek akademik non-komersial PeopleInsight dan **TIDAK diimplementasikan atau direkayasa**:

| Fitur / Rumus | Status | Dasar Otoritatif |
|---|---|---|
| Pajak Penghasilan (PPh 21 / TER) | **`OUT OF SCOPE / PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` M07 & `AGENTS.md`: *"Payroll simulation only: no tax/BPJS/proration or automatic bank transfer."* |
| Iuran BPJS Kesehatan / Ketenagakerjaan | **`OUT OF SCOPE / PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` M07 & `AGENTS.md`. |
| Prorata Gaji Paruh Bulan (Mid-Month Proration) | **`OUT OF SCOPE / PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` `PAY-03`: *"MVP tidak melakukan prorata, HR meninjau hasil."* |
| Pemotongan Otomatis Izin, Sakit, Keterlambatan, atau Alpa | **`OUT OF SCOPE / PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` M07 & `AGENTS.md`: *"Do not automatically deduct for leave or lateness."* |
| THR / Pesangon / Transfer Bank Nyata / Integrasi API Berbayar | **`OUT OF SCOPE / PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` & kebijakan Rp0. |
| Pembukaan Kembali (Reopen) Periode Final | **`PROHIBITED BY PRD`** | `PRD_PeopleInsight.md` `PAY-05`: periode final bersifat immutable; dikunci oleh trigger PostgreSQL `0027`. |

---

## 4. Audit Formula Perhitungan Payroll & Rekonsiliasi

Formula otoritatif PostgreSQL (`bigint` integer penuh, batas `0` s.d. `1.000.000.000` per komponen, tanpa float):

```text
present_days = COUNT(valid check-in dates in [period_start, period_end]
                     WHERE ISODOW BETWEEN 1..5 OR employee_schedules.is_day_off = false)
meal_total   = present_days * meal_rate
overtime     = overtime_auto + overtime_manual_adjustment    (constraint: overtime >= overtime_auto)
gross        = base_salary + fixed_allowance + meal_total + overtime + bonus
net          = gross - deduction                           (constraint: net >= 0)
```

- **Rekonsiliasi Manual PRD (`g15b1_payroll_e2e_acceptance.sql` — `PASS LIVE DATABASE`):**
  - Input: `base=4.000.000`, `fixed=300.000`, `present_days=20` × `meal_rate=25.000` (`500.000`), `overtime=250.000`, `bonus=500.000`, `deduction=150.000`.
  - Output Server: `gross = 5.550.000`, **`net = 5.400.000`** (cocok `100%` dengan contoh PRD M07).
- **Rekonsiliasi Live Multi-Company (`PI-HQ` IDR & `PI-SG` SGD — `PASS AUTHENTICATED` & `PASS BROWSER E2E`):**
  - `PI-HQ` `2026-11` (`4` karyawan): `PI-001` (`9.200.000` gross / `9.100.000` net pasca bonus `+250.000`, potongan `-100.000`) + `PI-002` (`7.835.000`) + `PI-003` (`7.040.000`) + `PI-004` (`4.275.000`) = **`Rp28.350.000` gross**, **`Rp28.250.000` net**.
  - `PI-SG` `2026-11` (`2` karyawan): `SG-001` (`5.600` gross / `5.550` net pasca bonus `+200`, potongan `-50`) + `SG-ADM` (`7.000` gross / `7.000` net) = **`SGD 12.600` gross**, **`SGD 12.550` net**.
  - `get_group_dashboard`: `IDR = Rp28.250.000` (`1` perusahaan) & `SGD = SGD 12.550` (`1` perusahaan) — **tidak pernah dijumlahkan lintas mata uang**.
