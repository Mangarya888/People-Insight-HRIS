# PeopleInsight Enterprise HRIS — G15-B.1 Payroll Implementation Report

> **Tanggal Implementasi:** 20 Desember 2026 (`Asia/Makassar` / WITA)  
> **Lingkungan:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Supabase Lokal (`127.0.0.1:54321`) · React `19` + Vite + Strict TypeScript + Tailwind CSS v4 · Anggaran `Rp0`  
> **Kebijakan Migrasi:** Migrasi `0001`–`0026` **TIDAK DIUBAH**. Hanya 1 migrasi aditif baru `0027` dibuat & diterapkan secara idempoten (2×).

---

## 1. Implementasi Database — Migrasi `0027`

File baru: [`supabase/migrations/0027_g15b1_payroll_integrity_and_approval_hardening.sql`](../supabase/migrations/0027_g15b1_payroll_integrity_and_approval_hardening.sql)

### 1.1 Trigger Immutability Tingkat Database (`DEF-G15B1-04`)
- `public.prevent_finalized_payroll_period_mutation()` (`SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon, authenticated`) + trigger `trg_payroll_periods_immutable_final` (`BEFORE UPDATE ON public.payroll_periods`): menolak pembukaan kembali (`finalized -> draft`) maupun mutasi `company_id`, `period_start`, `period_end`, `finalized_by`, `finalized_at`.
- `public.prevent_finalized_payroll_record_mutation()` (`SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon, authenticated`) + trigger `trg_payroll_records_immutable_final` (`BEFORE UPDATE ON public.payroll_records`): menolak mutasi seluruh kolom nominal & snapshot historis pada record dari periode `finalized`, hanya mengizinkan transisi satu arah `payment_status: unpaid -> paid` (`paid -> unpaid` ditolak dengan `INVALID_STATUS`).

### 1.2 Penguncian Kanonik Deterministik & Active-Company Boundary (`DEF-G15B1-01`, `DEF-G15B1-06`)
- **`public.admin_set_salary_component(...)`**:
  - Menegakkan `v_emp_company_id = public.current_active_company_id()` dan larangan self-salary (`FORBIDDEN`).
  - Mengunci seluruh periode eksisting perusahaan `>= p_effective_from` beserta `p_effective_from` dalam urutan menaik (`ORDER BY d ASC`) menggunakan `pg_advisory_xact_lock(hashtext('payroll:<company_id>:<month>'))` untuk menserialisasi terhadap `finalize_payroll`.
- **`public.generate_payroll(date)`**:
  - Kunci advisory kanonik lebih dulu → `payroll_periods FOR UPDATE`.
  - Memblokir regenerate saat `approval_instance_id` masih `pending` (`INVALID_STATUS`).
- **`public.update_payroll_draft(...)`**:
  - Kunci advisory kanonik lebih dulu → `payroll_records FOR UPDATE` → batas perusahaan aktif (`company_id = current_active_company_id()`) → tolak saat `finalized` (`PERIOD_FINALIZED`) atau `pending` Enterprise Approval (`INVALID_STATUS`).
- **`public.mark_payroll_paid(uuid)`**:
  - Kunci advisory kanonik lebih dulu → `payroll_records FOR UPDATE` → batas perusahaan aktif → hanya periode `finalized`.

### 1.3 Revalidasi Komponen Gaji Saat Finalisasi (`DEF-G15B1-02`, PRD `PAY-05`)
- **`public.finalize_payroll(uuid)`**:
  - Urutan kunci ketat: `advisory lock` → `payroll_periods FOR UPDATE` → `payroll_records FOR UPDATE ORDER BY employee_id ASC`.
  - Memblokir finalisasi langsung apabila terpasang `approval_instance_id` dengan status `pending`, `returned`, atau `rejected` (`APPROVAL_REQUIRED`).
  - Menyinkronkan ulang `base_salary`, `fixed_allowance`, dan `meal_rate` terbaru dari `salary_components` (scoped perusahaan, `effective_from <= period_start`), merekap ulang `present_days` & `overtime_auto` terverifikasi, serta menghitung ulang `meal_total`, `overtime`, `gross`, dan `net` sambil mempertahankan edit manual `overtime_manual_adjustment`, `bonus`, dan `deduction`.

### 1.4 Integrasi Penuh Enterprise Approval Engine & Double-Checked Idempotency (`DEF-G15B1-03`, `DEF-G15B1-08`)
- **`public.submit_approval_instance(text, uuid, text)`**:
  - Menambahkan double-check `idempotency_key` pasca-lock + gerbang `CROSS_COMPANY_FORBIDDEN`.
  - Untuk `module_type = 'payroll'`: mengakuisisi kunci kanonik `payroll:<company_id>:<period_start>` sebelum mengunci `payroll_periods`, menegakkan `company_id = current_active_company_id()` dan izin `payroll.manage`.
- **`public.process_approval_action(uuid, text, text, uuid, text)`**:
  - Menambahkan double-check `idempotency_key` pasca-lock + gerbang `CROSS_COMPANY_FORBIDDEN` sebelum memeriksa `v_period_status = 'finalized'`.
  - Saat persetujuan final untuk `module_type = 'payroll'` selesai (`overall_status = 'approved'`), memanggil `PERFORM public.finalize_payroll(v_inst.entity_id)` secara atomik dalam satu transaksi.

### 1.5 Skrip Uji SQL Baru & Fixture State-Independent
- Baru: [`supabase/tests/g15b1_payroll_e2e_acceptance.sql`](../supabase/tests/g15b1_payroll_e2e_acceptance.sql) (sandbox terisolasi `CO-B1T` dalam `BEGIN ... ROLLBACK`).
- Penyesuaian fixture `BEGIN ... ROLLBACK` (tanpa melemahkan assertion keamanan) pada 6 skrip lama (`g4_rls_acceptance.sql`, `g8_overtime_acceptance.sql`, `g13c2_operational_enforcement_acceptance.sql`, `g13d_approval_acceptance.sql`, `g14_1_security_regression.sql`, `g14_multi_company_acceptance.sql`) agar tetap deterministik setelah `PI-HQ` dan `PI-SG` memiliki periode payroll `finalized` persisten.

---

## 2. Implementasi Frontend (Forest Green & Warm Ivory)

| File | Perubahan yang Diimplementasikan |
|---|---|
| [`src/lib/format.ts`](../src/lib/format.ts) | Menambahkan `formatCurrency(amount, currency)` (`IDR` → `Rp...`, `SGD` → `SGD ...`) dan `formatCurrencyCompact(amount, currency)` tanpa merusak `formatIDR()`. |
| [`src/lib/errors.ts`](../src/lib/errors.ts) | Pemetaan pesan ramah pengguna berbahasa Indonesia untuk `APPROVAL_REQUIRED`, `SELF_APPROVAL_FORBIDDEN`, `DUPLICATE_APPROVAL_INSTANCE`, dan `CROSS_COMPANY_FORBIDDEN`. |
| [`src/types/domain.ts`](../src/types/domain.ts) | Menambahkan field opsional `company_id` dan `approval_instance_id` pada `PayrollPeriod`. |
| [`src/features/approvals/approvalEngineService.ts`](../src/features/approvals/approvalEngineService.ts) | Menambahkan `submitApprovalInstance(input)` dengan dukungan `idempotencyKey`. |
| [`src/features/payroll/payslipPdf.ts`](../src/features/payroll/payslipPdf.ts) | Menambahkan `buildPayslipPdfDoc()`, `createPayslipPdfPreviewUrl()`, serta dukungan mata uang dinamis (`IDR`/`SGD`) dengan watermark `SIMULASI`, tanpa NIK/rekening. |
| [`src/features/payroll/AdminPayrollPage.tsx`](../src/features/payroll/AdminPayrollPage.tsx) | Format mata uang aktif perusahaan (`IDR`/`SGD`), 5 KPI (termasuk `Total tunjangan` & `Total potongan`) dengan grid responsif `lg:grid-cols-3 2xl:grid-cols-5` (`DEF-G15B1-09`), `Ringkasan per Departemen`, pencarian/filter departemen/filter status bayar + paginasi (10/hal), modal konfirmasi regenerate draft `PAY-04`, validasi klien non-negatif & `deduction <= gross`, tombol `Ajukan persetujuan` + panel `Riwayat Enterprise Approval`, modal `Pratinjau PDF` & `Unduh slip PDF`, `aria-busy="true"`, guard `URL.revokeObjectURL`, serta penyembunyian toolbar kosong bagi Finance pada periode final (`DEF-G15B1-10`). |
| [`src/features/payroll/EmployeePayrollPage.tsx`](../src/features/payroll/EmployeePayrollPage.tsx) | Format mata uang dinamis perusahaan (`IDR`/`SGD`), tombol & modal `Pratinjau PDF` responsif (390px–1440px), tombol `Unduh slip PDF`, dan guard `URL.revokeObjectURL`. |
| [`src/features/analytics/AdminAnalyticsPage.tsx`](../src/features/analytics/AdminAnalyticsPage.tsx) | Format mata uang dinamis pada sumbu Y, tooltip, dan subjudul grafik `Payroll gross bulanan`. |
| [`tests/unit/g15b1-payroll-e2e.test.tsx`](../tests/unit/g15b1-payroll-e2e.test.tsx) | 3 suite unit test baru (`formatCurrency` IDR/SGD, `AdminPayrollPage` SGD/search/pagination/PAY-04 modal/validation/approval submit, `EmployeePayrollPage` SGD/PDF preview/download). |

---

## 3. Verifikasi Tidak Ada Perubahan Skema Tabel / Migrasi Lama
- `0001`–`0026`: **0 baris dimodifikasi**.
- Tidak ada tabel atau kolom baru yang ditambahkan pada `0027` (hanya fungsi trigger & pembaruan fungsi RPC via `CREATE OR REPLACE FUNCTION`), sehingga `docs/ERD.md` tetap akurat 100%.
- Tidak ada ketergantungan npm baru, tidak ada layanan berbayar, biaya tetap **Rp0**.
