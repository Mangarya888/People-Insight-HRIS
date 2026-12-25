# G15-D — Staging Deployment, Verification & Incident Runbook (`v2.0-rc2`)

**Target Release:** PeopleInsight HRIS 2.0 (`v2.0-rc2`, Migrasi `0001–0036`)  
**Kebijakan Operasional:** Non-destructive migration only (dilarang `db reset` / `DROP CASCADE` pada staging/produksi); zero secret di Git atau bundle klien; entry chunk kode aplikasi wajib `< 500 kB` via route-level `React.lazy`.

---

## 1. Pra-Syarat & Kontrak Environment (`.env.example`)

Konfigurasikan variabel berikut pada environment Vercel Staging/Production (JANGAN pernah menyimpan `service_role`, password DB, atau JWT secret di variabel `VITE_*` maupun Git):

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-or-anon-key>
```

Konfigurasi wajib di Dashboard Supabase Auth, Storage & Realtime sebelum deploy:
- **Public Signup:** `Disabled` (akun hanya diprovisioning oleh pengelola proyek / undangan terotorisasi).
- **Storage Buckets:** Pastikan 4 bucket (`attendance-photos`, `correction-evidence`, `employee-documents`, `leave-evidence`) seluruhnya berstatus **private** (`public = false`).
- **Supabase Realtime:** Pastikan layanan Realtime aktif untuk publikasi `supabase_realtime` (4 tabel operasional terdaftar oleh migrasi `0036`, tetap tunduk penuh pada RLS per perusahaan).

---

## 2. Urutan Deployment ke Staging / Produksi

### Langkah 1 — Backup Pra-Migrasi (Wajib jika DB sudah berisi data)
```bash
pg_dump "$STAGING_DB_URL" --format=custom --file="backup_pre_rc2_$(date +%Y%m%d_%H%M%S).dump"
```

### Langkah 2 — Penerapan Migrasi Berurutan (`0001` s.d. `0036`)
Terapkan seluruh **36 file migrasi** di `supabase/migrations/` secara berurutan dari `0001_g1_foundation.sql` hingga `0036_g15d_realtime_live_sync.sql` (seluruh migrasi `0030–0036` bersifat aditif dan idempoten).

### Langkah 3 — Verifikasi Katalog & Realtime Pasca-Migrasi (Harus 100% Lulus)
Jalankan query verifikasi berikut terhadap PostgreSQL target:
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
   WHERE n.nspname = 'public' AND NOT c.convalidated) AS unvalidated_constraints,
  (SELECT count(*) FROM pg_publication_tables
   WHERE pubname = 'supabase_realtime' AND schemaname = 'public') AS realtime_tables;
```
**Kriteria Lulus Wajib:** `migrations_db = 36`, `public_tables = rls_tables = 78`, `secdef_total = secdef_safe = 203`, `private_buckets = 4`, `unvalidated_constraints = 0`, `realtime_tables = 4` (`attendances`, `attendance_correction_requests`, `leave_requests`, `notifications`).

### Langkah 4 — Provisioning & Seeding Data Operasional Demo (Wajib untuk Lingkungan Demo/UAT)
> **Pelajaran Penting dari Live HTTPS Smoke Test ([G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md)):**  
> Menerapkan 36 migrasi skema saja akan menghasilkan database `HEALTHY` namun kosong (`0` karyawan, `0` komponen gaji, `0` lokasi kantor). Pastikan akun Auth demo telah ditautkan ke `public.profiles`, `public.user_company_memberships`, `public.user_role_assignments`, `public.departments`, `public.office_locations`, `public.employees` (`PI-001` s.d. `PI-004`), dan `public.salary_components` sebelum menjalankan skenario UAT penggajian penuh.

### Langkah 5 — Build, Unit Gate & Deploy Frontend (Vercel)
```bash
npm ci
npm run lint
npm run typecheck
npm run build
npx vitest run
```
Pastikan:
- Entry chunk `dist/assets/index-*.js` berukuran **`< 500 kB`** (sekitar `~272 kB` raw dengan route-level `React.lazy`, `0` warning chunk `> 500 kB`).
- `0` literal `service_role`, `0` hardcoded JWT, dan `0` teks `"akademik"` pada `src/` maupun `dist/`.
- Seluruh unit test Vitest (`30/30` file, `142/142` tes) lulus `100%`.

---

## 3. Smoke Test Pasca-Deploy (`P0–P9` / HTTPS Live)

Referensi hasil aktual pada `https://peopleinsight.vercel.app` terdokumentasi di [G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md):
1. **Public & SPA Deep-Link:** Buka `/` dan deep-link `/admin/payroll` saat logged-out → pastikan HTTP `200 OK` (bukan 404 Vercel), tema **Prussian & Celadon** aktif, favicon `#13222E`/`#2F6660`, dan redirect bersih ke `/login`.
2. **Admin & Live Realtime (`1440×900`):** Login Admin → verifikasi hard reload (F5) di `/admin/dashboard`, munculnya lencana hijau **`Live`** (`SUBSCRIBED`), kartu **Panduan Mulai Cepat HR**, dan **5 grup navigasi sidebar**.
3. **Reliability Audit:** Buka `/admin/integrations` → klik **Jalankan Audit Reliabilitas** → pastikan status **`HEALTHY`** (`100.00%` RLS `78/78`, `100.00%` `SECURITY DEFINER` `203/203`, `4` bucket privat, `0` dead-letter).
4. **Dual-Company Switcher:** Berpindah `PI-HQ` (`Asia/Makassar`, IDR) ↔ `PI-SG` (`Asia/Singapore`, SGD); pastikan label timezone di form/tabel berganti dinamis tanpa kebocoran data lintas perusahaan.
5. **Payroll 4-Langkah & SoD:** Uji alur 4 langkah pada `/admin/payroll`, konfirmasi pesan ramah `SOD_VIOLATION` saat self-approval revisi, dan unduh Payslip PDF v2.
6. **Employee Isolation & Unlinked Guard (`390×844` Mobile):** Login Employee pada context terpisah → pastikan `/admin/payroll`, `/admin/employees`, dan `/admin/integrations` diblokir ke `/403`, `0` horizontal overflow pada halaman ESS, serta akun yang belum tertaut menampilkan empty state ramah tanpa HTTP `406`/`400`.

---

## 4. Prosedur Rollback Aman (Non-Destructive)

1. **Frontend Rollback (Instan):** Gunakan fitur **Instant Rollback** pada dashboard Vercel ke deployment stabil sebelumnya.
2. **Database Rollback (Terkendali):**
   - **JANGAN** menjalankan `DROP CASCADE` atau menghapus data transaksi final (`payroll_records`, `integration_delivery_attempts`, `attendance_locked_periods`).
   - Untuk melepas tabel dari publikasi Realtime (`0036`) atau membatalkan objek aditif (`0035` s.d. `0030`), ikuti perintah rollback non-destruktif pada header komentar masing-masing file migrasi.

---

## 5. Playbook Triage Insiden Operasional

| Insiden | Deteksi | Langkah Penanganan Cepat |
|---|---|---|
| **Dead-Letter Queue (DLQ) menumpuk** | Audit `/admin/integrations` berstatus `DEGRADED` (`dead_letter_count > 0`) | 1) Buka `/admin/integrations` → filter `dead_letter` → klik **Detail** untuk membaca `last_error` & riwayat `integration_delivery_attempts`. 2) Pulihkan endpoint tujuan. 3) Jalankan **Replay Dead-Letter** dengan alasan audit ≥ 5 karakter. |
| **Dugaan Kebocoran Synthetic API Key** | Pemakaian tidak wajar atau laporan operator | 1) Buka `/admin/integrations` → tab **API Keys Sintetis**. 2) Klik **Cabut Key** (`KEY_REVOKED` berlaku seketika). 3) Terbitkan key baru dengan scope minimum. |
| **Akun Karyawan Baru Menampilkan Empty State Belum Tertaut** | Karyawan melihat pesan *"Akun Anda belum tertaut ke data master karyawan"* di `/employee/profile` atau `/employee/payroll` | Bukan kegagalan server (`0` HTTP 406/400 pada `v2.0-rc2`). Buka `/admin/employees` sebagai HR Admin → tambah/edit data karyawan → pilih email akun tersebut pada kolom tautan profil. |
| **Koreksi Payroll Pasca-Finalisasi** | Selisih nominal ditemukan setelah periode berstatus `finalized` | **Jangan** memodifikasi `payroll_records` langsung (immutable). Buat **Controlled Revision Run** di `/admin/payroll` → tab **Revisi Terkontrol**, lalu minta approver berbeda (SoD) untuk menyetujui & memfinalisasi. |
