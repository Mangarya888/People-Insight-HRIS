# G15-D — Staging Deployment, Verification & Incident Runbook

**Target Release:** PeopleInsight HRIS 2.0 (`v2.0-rc1`, Migrasi `0001–0035`)  
**Kebijakan Operasional:** Non-destructive migration only (dilarang `db reset` / `DROP CASCADE` pada staging/produksi); zero secret di Git atau bundle klien.

---

## 1. Pra-Syarat & Kontrak Environment (`.env.example`)

Konfigurasikan variabel berikut pada environment Vercel Staging/Production (JANGAN pernah menyimpan `service_role`, password DB, atau JWT secret di variabel `VITE_*` maupun Git):

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-or-anon-key>
```

Konfigurasi wajib di Dashboard Supabase Auth & Storage sebelum deploy:
- **Public Signup:** `Disabled` (akun hanya diprovisioning oleh pengelola proyek / undangan terotorisasi).
- **Storage Buckets:** Pastikan 4 bucket (`attendance-photos`, `correction-evidence`, `employee-documents`, `leave-evidence`) seluruhnya berstatus **private** (`public = false`).

---

## 2. Urutan Deployment ke Staging

### Langkah 1 — Backup Pra-Migrasi (Wajib jika DB Staging sudah berisi data)
```bash
pg_dump "$STAGING_DB_URL" --format=custom --file="backup_pre_rc1_$(date +%Y%m%d_%H%M%S).dump"
```

### Langkah 2 — Penerapan Migrasi Berurutan (`0001` s.d. `0035`)
Terapkan seluruh 35 file migrasi di `supabase/migrations/` secara berurutan dari `0001_g1_foundation.sql` hingga `0035_g15c_uat_p1_employee_contract_autosync.sql` (seluruh migrasi `0030–0035` bersifat aditif dan idempoten).

### Langkah 3 — Verifikasi Katalog Pasca-Migrasi (Harus 100% Lulus)
Jalankan query verifikasi berikut terhadap PostgreSQL Staging:
```sql
SELECT
  (SELECT count(*) FROM supabase_migrations.schema_migrations) AS migrations_db,
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') AS public_tables,
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity) AS rls_tables,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef) AS secdef_total,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) c WHERE c LIKE 'search_path=%')) AS secdef_safe,
  (SELECT count(*) FROM storage.buckets WHERE public = false) AS private_buckets,
  (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
   WHERE n.nspname = 'public' AND NOT c.convalidated) AS unvalidated_constraints;
```
**Kriteria Lulus Wajib:** `migrations_db = 35`, `public_tables = rls_tables = 78`, `secdef_total = secdef_safe = 203`, `private_buckets = 4`, `unvalidated_constraints = 0`.

### Langkah 4 — Build & Deploy Frontend (Vercel Staging)
```bash
npm ci
npm run lint
npm run typecheck
npm run build
```
Verifikasi tidak ada `service_role` atau hardcoded JWT pada artefak `dist/`, lalu deploy ke project Vercel Staging (dengan env `VITE_SUPABASE_URL` & `VITE_SUPABASE_PUBLISHABLE_KEY` milik Staging).

---

## 3. Smoke Test Staging Pasca-Deploy (`P0–P9` Sintetis Staging)

1. **Auth & Isolation:** Login `P1` (`PI-HQ`) dan `P7` (`PI-SG`); konfirmasi `PI-SG` tidak dapat melihat karyawan, payroll, outbox, atau dokumen privat `PI-HQ`.
2. **Dual-Company Switcher:** Login `P9`; berpindah `PI-HQ` (`Asia/Makassar`, IDR) ↔ `PI-SG` (`Asia/Singapore`, SGD); pastikan cache bersih dan label timezone/mata uang berganti dinamis.
3. **Core HR & Attendance:** Onboard 1 karyawan uji → konfirmasi kontrak awal otomatis terbuat (`0035`) → uji check-in GPS di dalam & di luar radius (penolakan server `OUTSIDE_RADIUS`).
4. **Payroll & SoD:** Uji draft payroll + `compute_payroll_period_statutory`, uji `SOD_VIOLATION` pada self-approval revision, dan verifikasi unduhan Payslip PDF v2 (Prussian & Celadon).
5. **Reliability Audit:** Buka `/admin/integrations` → klik **Jalankan Audit Reliabilitas** → pastikan status `HEALTHY` (`100%` RLS, `100%` `SECURITY DEFINER`, `0` dead-letter).

---

## 4. Prosedur Rollback Aman (Non-Destructive)

1. **Frontend Rollback (Instan):** Pada Vercel dashboard, jalankan **Instant Rollback** ke deployment terakhir yang stabil.
2. **Database Rollback (Terkendali):**
   - **JANGAN** menjalankan `DROP CASCADE` atau menghapus data transaksi final (`payroll_records`, `integration_delivery_attempts`, `attendance_locked_periods`).
   - Untuk pembatalan aditif migrasi spesifik (`0035` s.d. `0030`), ikuti urutan manual non-destruktif yang terdokumentasi pada header komentar setiap file migrasi, atau lakukan restore dari snapshot backup pra-migrasi (Langkah 1) setelah membekukan trafik aplikasi.

---

## 5. Playbook Triage Insiden Operasional

| Insiden | Deteksi | Langkah Penanganan Cepat |
|---|---|---|
| **Dead-Letter Queue (DLQ) menumpuk** | Audit `/admin/integrations` berstatus `DEGRADED` (`dead_letter_count > 0`) | 1) Buka `/admin/integrations` → filter `dead_letter` → klik **Detail** untuk membaca `last_error` & riwayat immutable `integration_delivery_attempts`. 2) Perbaiki endpoint/jaringan penyebab error. 3) Jalankan **Replay Dead-Letter** dengan alasan audit ≥ 5 karakter (status kembali ke `pending`, `attempt_count = 0`). |
| **Dugaan Kebocoran Synthetic API Key** | Alert pemakaian tidak wajar atau laporan operator | 1) Buka `/admin/integrations` → tab **API Keys Sintetis**. 2) Klik **Cabut Key** (`revoke_synthetic_api_key`) — pencabutan berlaku seketika (`KEY_REVOKED`). 3) Terbitkan key baru dengan scope minimum. |
| **Audit Reliabilitas berstatus `CRITICAL`** | `rls_coverage_pct < 100%`, `secdef_safe_pct < 100%`, `public_buckets > 0`, atau `unvalidated_constraints > 0` | 1) Bekukan deployment baru segera. 2) Inspeksi kolom `details jsonb` pada `system_reliability_audits`. 3) Identifikasi tabel/fungsi/bucket bermasalah via katalog PostgreSQL dan terapkan migrasi perbaikan aditif sebelum membuka akses kembali. |
| **Koreksi Payroll Pasca-Finalisasi** | Kesalahan nominal ditemukan setelah periode berstatus `finalized` | **Jangan** memodifikasi `payroll_records` secara langsung (immutable). Buat **Controlled Revision Run** append-only pada `/admin/payroll` → tab **Revisi Terkontrol**, lalu minta approver berbeda (SoD `approved_by <> requested_by`) untuk menyetujui & memfinalisasi. |
