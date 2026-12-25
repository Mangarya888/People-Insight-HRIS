# G15-D — Staging & Production Readiness Audit

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Release Candidate:** `v2.0-rc1` *(Baseline Git sebelum G15-D: `0c00b40` / tag `v2.0-g15-c-uat-complete`)*  
**Status Lingkungan:** **Local Engineering Readiness PASS — NOT DEPLOYED TO STAGING OR PRODUCTION** *(menunggu provisioning infrastruktur cloud & persetujuan pemilik proyek)*

---

## 1. Matriks Kesiapan Menyeluruh (`v2.0-rc1`)

| Domain Audit | Indikator & Bukti Aktual | Status Lokal | Catatan / Tindak Lanjut Pre-Go-Live |
|---|---|---|---|
| **1. Keamanan & RLS** | `78 / 78` tabel `public` ber-RLS aktif (`100.00%`); `203 / 203` fungsi `SECURITY DEFINER` aman (`SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon`); `4 / 4` bucket Storage privat (`public = false`); `0` literal `service_role`, `0` hardcoded JWT (`eyJ...`), `0` `dangerouslySetInnerHTML`/`eval` pada `src/` & `dist/`. | **PASS** | Aktifkan proteksi Auth/SMTP, MFA admin, dan CORS strict di proyek Supabase Staging/Prod. |
| **2. Database & Migrasi (`0001–0035`)** | `35 / 35` file migrasi (`0001_g1_foundation.sql` s.d. `0035_g15c_uat_p1_employee_contract_autosync.sql`) cocok 100% dengan `supabase_migrations.schema_migrations`; `0` unvalidated constraints; periode final Nov 2026 utuh (`Rp28.250.000`). | **PASS** | Terapkan migrasi secara berurutan pada DB Staging kosong/fresh sebelum memotong trafik. |
| **3. Backup & Disaster Recovery (DR)** | Uji `pg_dump --schema=public --schema-only` pada PostgreSQL lokal: `EXIT=0`, ukuran output `2.515.982` byte (`~2,52 MB`), `78` pernyataan `CREATE TABLE public.*`, file sementara OS dihapus segera (`temp_dump_removed=True`). | **PASS** | Aktifkan daily automated backups & Point-in-Time Recovery (PITR) di Supabase Staging/Prod serta uji restore penuh ke instance staging terpisah. |
| **4. Frontend Bundle & UI (Prussian & Celadon)** | `npm run build` EXIT 0 (`dist/assets/index-*.js`: `1.102,07 kB` raw / `260,58 kB` gzip; `vendor-charts`: `434,80 kB` / `116,42 kB` gzip; `vendor-pdf`: `386,88 kB` / `126,74 kB` gzip; `vendor-supabase`: `228,59 kB` / `60,25 kB` gzip; `index.css`: `50,13 kB` / `9,51 kB` gzip). `0` `"akademik"` di `src/` & `dist/`; `0` fallback URL lokal `127.0.0.1` pada klien Supabase (`127.0.0.1` di bundle hanya berupa teks bantuan aturan SSRF webhook). Palet **Prussian & Celadon** terverifikasi 4 viewport (`0` overflow). | **PASS** | *Catatan optimasi non-blocker:* Chunk utama `index-*.js` (`1,10 MB` raw / `260,6 kB` gzip) memunculkan peringatan Vite `>500 kB`; route-level `React.lazy` direkomendasikan pasca-RC. Label `WITA` statis pada beberapa modal sekunder warisan G1–G8 (`ShiftForm`, `SettingsPage`, `AdminDataPage`, `EmployeeLeavesPage`) dicatat non-blocker karena kalkulasi server & seluruh halaman inti sudah memakai `companies.timezone` dinamis. |
| **5. Multi-Company Isolation** | Isolasi penuh `PI-HQ` (`IDR`, `Asia/Makassar`) vs `PI-SG` (`SGD`, `Asia/Singapore`) teruji pada RLS DB, RPC terautentikasi HS256 JWT + `ANON_KEY` lintas `P0–P9`, Storage privat (`signedURL=false` lintas perusahaan), dan Chrome Company Switcher. | **PASS** | Jalankan ulang smoke test isolasi lintas tenant di lingkungan Staging setelah provisioning akun staging. |
| **6. Observability, Outbox & API Keys** | `run_system_reliability_audit` menghasilkan **`healthy`** (`rls=100.00%`, `secdef=100.00%`, `buckets=4`, `unval=0`, `pending=0`, `dlq=0`) untuk `PI-HQ` dan `PI-SG`; `FOR UPDATE SKIP LOCKED` 0 overlap; synthetic API keys menyimpan `key_prefix` + `SHA-256` saja (`0` plaintext). | **PASS** | Hubungkan log terstruktur, alerting eksternal, dan worker outbox terjadwal saat masuk Staging/Prod. |
| **7. Dependency & Env Contract Audit** | `npm audit --omit=dev --json`: **`0` vulnerabilities** (`0` info, `0` low, `0` moderate, `0` high, `0` critical). `.env.example` memuat tepat 2 variabel publik (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) ber-placeholder tanpa secret. | **PASS** | Jadwalkan `npm audit` berkala pada CI/CD sebelum setiap release staging. |

---

## 2. External Pre-Go-Live Prerequisites (Out of Local Scope)

Status **Local Release Candidate (`v2.0-rc1`)** **TIDAK** berarti sistem siap menerima trafik produksi riil secara langsung. Prasyarat eksternal berikut wajib dipenuhi di luar lingkungan pengembangan lokal sebelum Go-Live:

1. **Infrastruktur Cloud Staging & Produksi Terpisah:** Provisioning proyek Supabase Staging dan Production tersendiri (akun & secret terpisah, tanpa berbagi database lokal/demo) serta proyek Vercel dengan branch preview/production terisolasi.
2. **Keamanan Jaringan, DNS, TLS & HTTP Headers:** Domain resmi dengan TLS 1.2+, HSTS, Content-Security-Policy (CSP), X-Frame-Options/frame-ancestors, konfigurasi CORS ketat hanya untuk origin aplikasi resmi, serta edge WAF & rate-limiting di tingkat CDN/API gateway.
3. **Auth, SMTP & Provisioning Produksi:** Menonaktifkan public signup di dashboard Supabase Auth, konfigurasi SMTP transaksional resmi untuk undangan/reset sandi, kebijakan rotasi sandi/MFA untuk `super_admin` dan `company_admin`, serta penghapusan total akun sintetis `P0–P9`.
4. **Backup Otomatis, PITR & Uji Restore DR:** Mengaktifkan backup harian otomatis, Point-in-Time Recovery (PITR), enkripsi backup at-rest, dan melaksanakan simulasi restore database + Storage end-to-end pada instance staging terpisah.
5. **Tinjauan Hukum, Pajak & Kepatuhan Payroll/Privasi:** Seluruh modul PPh 21 TER, BPJS, SG CPF, THR, Final Settlement, dan Bank Batch CSV saat ini berstatus **simulasi non-filing (`SIMULATION_ONLY`)**. Diperlukan audit konsultan pajak/ketenagakerjaan, persetujuan format e-Bupot/bank resmi, serta evaluasi kepatuhan UU PDP / PDPA sebelum memproses data karyawan, pajak, atau transfer gaji riil.
