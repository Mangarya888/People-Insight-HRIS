# G15-B.6 — Enterprise Integration & System Reliability Report

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-B.6` (Enterprise Integration & System Reliability)  
**Environment:** Local Isolated Dev (`127.0.0.1:54321` / PostgreSQL `127.0.0.1:54322` / isolated Vite `127.0.0.1:5175`)  
**Status:** **G15-B.6 COMPLETE** *(local isolated dev; belum production-ready / belum dideploy; tanpa pemanggilan webhook/API eksternal riil)*

---

## 1. Ringkasan 3 Pilar Implementasi (`0034`)

Seluruh perubahan database bersifat **100% aditif** terhadap migrasi `0001–0033`, tanpa reset database dan tanpa memutasi data historis (periode final Nov 2026 tetap utuh `Rp28.250.000`).

| Pilar | Objek Database (`0034_g15b6_enterprise_integration_reliability.sql`) | Kemampuan Terverifikasi |
|---|---|---|
| **Pilar 1 — Transactional Outbox, Webhook & Dead-Letter Queue** | `integration_webhook_endpoints`, `integration_outbox_events`, `integration_delivery_attempts` (append-only immutable); RPC `upsert_webhook_endpoint`, `emit_integration_event`, `claim_outbox_events_for_delivery`, `record_outbox_delivery_result`, `replay_dead_letter_event` | Validasi URL webhook `https://` / `http://127.0.0.1` dengan blokir SSRF metadata IP (`169.254.169.254`, `169.254.*`, `metadata.google.internal`); enqueue idempoten (`UNIQUE(company_id, idempotency_key)` + SHA-256 signature); claiming worker paralel bebas tumpang tindih dengan `FOR UPDATE SKIP LOCKED`; backoff eksponensial + eskalasi otomatis ke `dead_letter`; log percobaan immutable (`DELIVERY_LOG_IMMUTABLE`); replay dead-letter dengan alasan wajib ≥ 5 karakter. |
| **Pilar 2 — Scoped Synthetic API Keys (Zero Plaintext Storage)** | `integration_api_keys`; RPC `issue_synthetic_api_key`, `revoke_synthetic_api_key`, `verify_synthetic_api_key` | Format key sintetis `pi_sim_...` hanya dikembalikan sekali saat penerbitan; database hanya menyimpan `key_prefix` + `key_hash_sha256` (0 plaintext tersimpan); verifikasi scope, masa berlaku, isolasi perusahaan, dan pencabutan (`KEY_REVOKED`). |
| **Pilar 3 — System Reliability & Invariant Audit** | `system_reliability_audits`; RPC `run_system_reliability_audit` | Menghitung invarian langsung dari katalog PostgreSQL (`pg_tables`, `pg_proc`, `storage.buckets`, `pg_constraint`) dan antrean outbox perusahaan aktif (`rls_coverage_pct`, `secdef_safe_pct`, `private_buckets_count`, `unvalidated_constraints_count`, `pending_outbox_count`, `dead_letter_count`, `overall_status`: `healthy`/`degraded`/`critical`). |

---

## 2. Evolusi Baseline Database (`0033` → `0034`)

| Metrik PostgreSQL (`127.0.0.1:54322`) | Baseline G15-B.5 (`0033`) | Setelah `0034` (Aktual) |
|---|---:|---:|
| Migrasi terdaftar (`schema_migrations`) | 33 / 33 | **34 / 34** |
| Tabel `public` dengan RLS aktif | 73 / 73 | **78 / 78** (+5 tabel baru) |
| Fungsi `SECURITY DEFINER` aman (`SET search_path = ''`) | 192 / 192 | **202 / 202** (+10 fungsi baru) |
| Bucket Storage privat (`public = false`) | 4 / 4 | **4 / 4** |
| Unvalidated constraints | 0 | **0** |
| Periode final Nov 2026 (`PI-HQ` net) | `28.250.000` | **`28.250.000` (Utuh)** |

---

## 3. Konsol UI Integrasi & Reliabilitas (Prussian & Celadon) + Penutupan 2 Polish P3

1. **`src/features/integrations/integrationService.ts` & `src/features/integrations/AdminIntegrationsPage.tsx`:**
   - Terdaftar pada route `/admin/integrations` dan sidebar `AppShell.tsx` (grup `Sistem`, khusus otorisasi `access_control.manage` / `organization.manage`).
   - Menyediakan kartu kesehatan sistem & tombol `Jalankan Audit Reliabilitas`, monitor Outbox & Dead-Letter lengkap dengan filter status & slide-over drawer payload + riwayat attempt + form `Replay Dead-Letter`, manajemen Webhook Endpoints SSRF-hardened, serta penerbitan & pencabutan Synthetic API Keys (tampil-sekali dengan tombol `Salin Key`).
2. **Penutupan 2 Polish P3 Sisa G15-B.4:**
   - `DEF-G15B4-UI-MINOR-01` (**CLOSED**): Menghapus teks `"Lingkungan demonstrasi akademik · Data sintetis · Zona waktu WITA"` di `LoginPage.tsx` → `"Enterprise Multi-Company HRIS · Data sintetis · Zona waktu per entitas"`, dan memigrasikan `FreshnessBanner.tsx`, `AdminDashboardPage.tsx`, serta `AdminAnalyticsPage.tsx` ke `formatTimeInTimezone` dinamis per entitas.
   - `DEF-G15B4-UI-MINOR-02` (**CLOSED**): Merapikan topbar mobile `390px` di `AppShell.tsx` (`max-w-[116px]` switcher, compact spacing, `flex-1 min-w-0`) sehingga judul panjang (`Integrasi & Reliabilitas`, `Ringkasan SDM`) terbaca utuh dengan `0` horizontal overflow & `headerOverflow=false`.

---

## 4. Ringkasan Concurrency 2-Sesi PostgreSQL (`pg_locks`)

Diujikan via `scratch/b6_phase_a_concurrency.cjs` dengan 2 koneksi PostgreSQL paralel nyata:

| Skenario | Mekanisme Lock | Bukti `pg_locks` / `pg_stat_activity` | Hasil Aktual | Status |
|---|---|---|---|---|
| **C1** 2 worker paralel `claim_outbox_events_for_delivery` | `FOR UPDATE SKIP LOCKED` | `0\|transactionid:ExclusiveLock\|Timeout:PgSleep` | `worker1=2, worker2=2, overlap=0` | **PASS** |
| **C2** Duplicate `emit_integration_event` | `pg_advisory_xact_lock` + `uq_outbox_events_company_idem` | `1\|advisory:ExclusiveLock\|Lock:advisory` | `rows=1, replay=true` | **PASS** |
| **C3** Concurrent `replay_dead_letter_event` | `pg_advisory_xact_lock` + `FOR UPDATE` | `1\|advisory:ExclusiveLock\|Lock:advisory` | `s1_code=0, s2_code=3, double_replay_blocked=true` | **PASS** |
| **C4** Parallel `run_system_reliability_audit` (`PI-HQ` & `PI-SG`) | Disjoint company scope | `none (disjoint companies)` | `distinct_companies=2, hq_ok=true, sg_ok=true` | **PASS** |

---

## 5. Browser E2E, Visual QA 4 Viewport & Performance Benchmark

### 5.1 Browser E2E (`127.0.0.1:5175` → `127.0.0.1:54321`, `0` request ke `supabase.co`)
- **5/5 perjalanan PASS:** `E2E-1_LOGIN_P3_NEUTRAL`, `E2E-2_DASHBOARD_FRESHNESS_AND_MOBILE_TOPBAR`, `E2E-3_HQ_AUDIT_OUTBOX_DLQ_REPLAY`, `E2E-4_WEBHOOK_SSRF_AND_API_KEY_LIFECYCLE`, `E2E-5_MULTI_COMPANY_SG_SWITCH_ISOLATION`.
- **Kebersihan runtime:** `0` console errors, `0` page exceptions, `0` unexpected HTTP errors (`1` expected negative `400` untuk uji blokir SSRF `169.254.169.254`).

### 5.2 Visual QA 4 Viewport (Prussian & Celadon)
- **9/9 screenshot terverifikasi visual** (`login_1440.png`, `dashboard_hq_390.png`, `integrations_hq_{1440,1280,768,390}.png`, `integrations_dlq_drawer_1440.png`, `integrations_apikeys_1440.png`, `integrations_sg_1440.png`):
  - **Horizontal overflow:** `0 / 9` (`scrollWidth === innerWidth` termasuk `390px`), `headerOverflow: 0 / 9`.
  - **Netralitas (`BOUNDARY-1`):** `0` `"akademik"`, `0` static `WITA`.

### 5.3 Performance Benchmark (`EXPLAIN (ANALYZE, BUFFERS)`)

| Query | Tabel & Indeks | Rows | Planning (ms) | Execution (ms) | Buffers |
|---|---|---:|---:|---:|---|
| **Q1** Outbox claim queue | `integration_outbox_events` (`Index Scan` via `idx_outbox_events_company_created`) | 1 | 0.410 | **0.066** | `shared hit=5` (0 read) |
| **Q2** API keys lookup | `integration_api_keys` (`Index Scan` via `idx_api_keys_company_status`) | 1 | 0.181 | **0.043** | `shared hit=2` (0 read) |
| **Q3** Reliability audit history | `system_reliability_audits` (`Bitmap Index Scan` via `idx_reliability_audits_company_created`) | 1 | 0.115 | **0.031** | `shared hit=2` (0 read) |
| **Q4** Delivery attempts log | `integration_delivery_attempts` (`Index Scan` via `idx_delivery_attempts_event`) | 3 | 0.277 | **0.066** | `shared hit=4` (0 read) |
