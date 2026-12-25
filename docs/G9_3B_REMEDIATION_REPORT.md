# G9.3B — Migration Remediation & Live Re-Execution Report

> **Tanggal:** 20 Desember 2026  
> **Lingkungan Eksekusi:** Windows 11 · Docker Desktop `4.103.0` (Engine `29.10.2`, konteks lokal `desktop-linux`) · Supabase CLI `3.7.0` · PostgreSQL `17.12.0.009` (`127.0.0.1`) · `psql 19.0`  
> **Kepatuhan Keamanan:** 100% lokal (`127.0.0.1`), 0 akses produksi, 0 pembacaan secret produksi, 0 penghapusan volume Docker, 0 modifikasi tanpa izin (hanya `DEF-G9.3-01` dan `DEF-G9.3-02` yang diperbaiki; `0017` dihentikan & dilaporkan tanpa modifikasi sepihak).

---

## 1. Remediasi Terverifikasi `DEF-G9.3-01` — `0016_g14_multi_company_management.sql` (`PASS — Verified Live`)

- **Verifikasi Pra-Perubahan:** Migrasi `0016` dikonfirmasi belum pernah diterapkan ke produksi maupun lingkungan bersama lain (hanya migrasi `0001`–`0006` yang pernah diterapkan sebelumnya; repositori tidak ter-link ke proyek cloud).
- **Perubahan Eksak (Before / After Diff pada baris 426–503 [0016_g14_multi_company_management.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0016_g14_multi_company_management.sql#L426-L503)):**
  ```diff
  -CREATE OR REPLACE FUNCTION public.rbac_scope_covers(
  -  p_granted_scope_type text,
  -  p_granted_scope_id uuid,
  -  p_required_scope_type text,
  -  p_required_scope_id uuid
  -)
  +CREATE OR REPLACE FUNCTION public.rbac_scope_covers(
  +  p_held_scope_type text,
  +  p_held_scope_id uuid,
  +  p_req_scope_type text,
  +  p_req_scope_id uuid
  +)
  ```
  Seluruh referensi keempat parameter di dalam body fungsi diselaraskan (`p_granted_scope_type` → `p_held_scope_type`, `p_granted_scope_id` → `p_held_scope_id`, `p_required_scope_type` → `p_req_scope_type`, `p_required_scope_id` → `p_req_scope_id`). Logika bisnis, tipe parameter, `SECURITY DEFINER`, `SET search_path = ''`, dan `GRANT` tidak berubah; tanpa `DROP FUNCTION`.
- **Hasil Verifikasi Live PostgreSQL `17.12.0.009`:** **`PASS`!** `Applying migration 0016_g14_multi_company_management.sql...` selesai **100% tanpa error**! Total migrasi lulus live naik dari **15/17 → 16/17 (`0001`–`0016`)**.

---

## 2. Remediasi `DEF-G9.3-02` — `supabase/seed.sql` (`CODE REMEDIATED — Live Seed Blocked by 0017`)

- **Perubahan Eksak (Before / After Diff pada [supabase/seed.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/seed.sql)):**
  ```diff
  -INSERT INTO public.departments (code, name, is_active)
  +INSERT INTO public.departments (company_id, code, name, is_active)
   VALUES
  -  ('ENG', 'Teknologi Informasi', true),
  -  ('OPS', 'Operasional', true),
  -  ('FIN', 'Keuangan & SDM', true)
  -ON CONFLICT (code) DO NOTHING;
  +  ('00000000-0000-4000-8000-000000000010'::uuid, 'ENG', 'Teknologi Informasi', true),
  +  ('00000000-0000-4000-8000-000000000010'::uuid, 'OPS', 'Operasional', true),
  +  ('00000000-0000-4000-8000-000000000010'::uuid, 'FIN', 'Keuangan & SDM', true)
  +ON CONFLICT (company_id, upper(code)) DO NOTHING;
  ```
  Dan untuk `public.employees`: menyertakan `company_id = '00000000-0000-4000-8000-000000000010'::uuid`, menyaring lookup departemen berdasarkan `company_id` & `upper(code)`, serta menggunakan `ON CONFLICT (company_id, upper(employee_code)) DO NOTHING` yang cocok persis dengan indeks unik `uq_employees_company_code` dari `0016`.
- **Inspeksi `seed_historical_demo.sql` & 18 Skrip Uji SQL (`Read-Only`):**
  - Seluruh 18 skrip di `supabase/tests/` dan `seed_historical_demo.sql` dipindai untuk `ON CONFLICT`. Tidak ada file lain yang menggunakan `ON CONFLICT (code)` atau `ON CONFLICT (employee_code)`.
  - Catatan non-blocker pada [seed_historical_demo.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/seed_historical_demo.sql#L19-L36): query `office_locations WHERE is_active = true LIMIT 1` & loop `employees` belum memfilter `company_id` secara eksplisit (tidak dimodifikasi pada G9.3B sesuai aturan tanpa modifikasi file tak terkait; dilaporkan sebagai temuan minor).
- **Status Verifikasi Live `seed.sql`:** **`BLOCKED`** — eksekusi `seed.sql` oleh `supabase start` belum tercapai karena migrasi `0017` berhenti terlebih dahulu pada Statement 104 (`DEF-G9.3-03`).

---

## 3. Temuan Baru Live PostgreSQL — `DEF-G9.3-03` (`0017` Statement 104, P0 Blocker)

- **Migrasi:** [0017_g14_1_tenant_isolation_hardening.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0017_g14_1_tenant_isolation_hardening.sql#L1516-L1536), **Statement 104 (baris 1523)**
- **Pesan Error Persis PostgreSQL `17.12.0.009`:**
  ```text
  ERROR: column "allocation_id" does not exist (SQLSTATE 42703)
  At statement: 104
  CREATE POLICY leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1
        FROM public.leave_balance_allocations a
        JOIN public.leave_balance_ledger l ON l.id = a.debit_ledger_id
        WHERE a.id = allocation_id
  ```
- **Akar Penyebab Terverifikasi:** Pada DDL asli [0007_advanced_leave_management.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0007_advanced_leave_management.sql#L214-L224) baris 219, nama kolom FK di tabel `public.leave_balance_allocation_reversals` adalah **`original_allocation_id`**, bukan `allocation_id`.
- **Audit Statis Sisa `0017` (Baris 1524–4790):** Seluruh kebijakan RLS sisanya (`employee_schedules`, `schedule_change_logs`, `overtime_requests`, `overtime_approval_logs`, `attendance_correction_requests`, `attendance_correction_logs`, `employee_assignments`, `reporting_lines`, RBAC, Approval, 4 Storage buckets) serta seluruh 47 tanda tangan fungsi vs `REVOKE`/`GRANT` telah diperiksa silang terhadap DDL `0001`–`0016` — tidak ditemukan salah nama kolom atau ketidakcocokan tanda tangan lain.
- **Usulan Perbaikan Minimal (1 Baris — Menunggu Persetujuan Pemilik):**
  ```diff
  -      WHERE a.id = allocation_id
  +      WHERE a.id = original_allocation_id
  ```
  *(Pada [0017_g14_1_tenant_isolation_hardening.sql](file:///c:/Users/angga/Downloads/PeopleInsight/supabase/migrations/0017_g14_1_tenant_isolation_hardening.sql#L1523), tanpa menyentuh `0001`–`0016` dan tanpa melemahkan kebijakan RLS.)*
