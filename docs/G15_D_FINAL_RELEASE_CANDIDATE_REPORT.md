# G15-D — Final Release Candidate Report (`v2.0-rc2`)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-D` — Staging & Production Readiness, Realtime Live Sync, Live HTTPS Smoke Verification & Beginner-Friendly UX Polish (`v2.0-rc2`)  
**Status Engineering (`v2.0-rc2`):** **G15-D COMPLETE — Release Candidate `v2.0-rc2` Verified (36 Migrations, 78/78 RLS, 203/203 SECDEF, 142/142 Unit Tests, Entry Bundle < 500 kB)**  
**Status Live HTTPS (`https://peopleinsight.vercel.app`):** **INFRASTRUCTURE, SECURITY & REALTIME LIVE VERIFIED `HEALTHY`** *(menunggu seeding dataset operasional demo pada Supabase remote untuk skenario data end-to-end penuh — lihat [G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md))*

---

## 1. Ringkasan Perjalanan Milestone (`G9` → `G15-D v2.0-rc2`)

| Fase / Milestone | Cakupan Utama yang Diselesaikan | Bukti Utama |
|---|---|---|
| **G9 — Foundation Hardening** | Fondasi RBAC, absensi, cuti, lembur, koreksi absensi, shift & jadwal, dan audit migrasi awal. | Skema dasar + RLS + tes unit awal |
| **G15-A — Multi-Company Stabilization** | Hardening isolasi multi-company (`PI-HQ` vs `PI-SG`), perbaikan cross-tenant frontend/DB, dan regresi keamanan. | `G15_A_FINAL_ACCEPTANCE_REPORT.md` |
| **G15-B.1 — Payroll Core E2E** | Komponen gaji, draft/finalisasi immutable, multi-currency (`IDR`/`SGD`), dan integrasi approval payroll. | `g15b1_payroll_e2e_acceptance.sql` PASS |
| **G15-B.2 — Analytics, ETL & Reporting** | Fact table ETL idempoten, multi-domain analytics, Group Dashboard, dan ekspor CSV/XLSX/PDF aman. | `g15b2_analytics_etl_reporting_acceptance.sql` PASS |
| **G15-B.3 — Enterprise RBAC, Delegation & Approval Engine** | Workflow approval berversi, delegasi berbatas waktu & scope, SLA monitoring, decision history, dan notifikasi. | `g15b3_rbac_delegation_approval_acceptance.sql` PASS |
| **G15-B.4 — Core HR, Lifecycle, Attendance & Prussian-Celadon UI** | Migrasi `0030` & `0031`: kontrak efektif (`EXP-1`), bulk transfer + anti-siklus (`EXP-2`), undangan & offboarding (`EXP-3`), timezone perusahaan, GPS server-side, shift overnight, revisi jadwal berversi & locked period (`EXP-4`), desain resmi **Prussian & Celadon**. | Tag `v2.0-g15-b4-complete` (`31` migrasi, `12/12` E2E, `8/8` concurrency) |
| **G15-B.5 — Payroll Expansion & Compensation** | Migrasi `0032` & `0033`: prorata kontrak + locked attendance queue, PPh 21 TER (PP 58/2023) & BPJS (`ID`) vs SG Statutory Sim (`SG`), Off-Cycle THR/Final Settlement, Controlled Revision Runs + SoD, Bank Batch CSV sintetis (`SHA-256`), Payslip PDF v2. | Tag `v2.0-g15-b5-complete` (`33` migrasi, `25/25` SQL, `22/22` JWT, `6/6` concurrency) |
| **G15-B.6 — Enterprise Integration & System Reliability** | Migrasi `0034`: Transactional Outbox (`SKIP LOCKED`), Webhook SSRF-hardened, DLQ Replay, Synthetic API Keys (`0` plaintext), System Reliability Audit, konsol `/admin/integrations`, penutupan 2 polish P3 G15-B.4. | Tag `v2.0-g15-b6-complete` (`34` migrasi, `78/78` RLS, `133/133` Vitest) |
| **G15-C — Full System UAT (Feature Freeze)** | Regresi lintas milestone `8/8` SQL (`B.1–B.6`), `8/8` cross-domain UAT (`UAT-01..UAT-08`) lintas `P0–P9` + `ANON`, penutupan 2 bugfix P1 (`0035` auto-provision kontrak & timezone `AdminApprovalMonitoringPage`), `24/24` Visual QA 4 viewport (`0` overflow/error). | Tag `v2.0-g15-c-uat-complete` (`35` migrasi, `203/203` SECDEF, `0` defect terbuka) |
| **G15-D (`v2.0-rc1`) — Readiness Audit & DR Kit** | Static security & bundle hygiene audit (`0` `service_role`/JWT/`eval`/`akademik`), `npm audit --omit=dev` (`0` vulnerabilities), `.env.example` placeholder contract, DB DR `pg_dump --schema-only` (`EXIT=0`, `2,52 MB`, `78` tabel), Staging Runbook & Readiness Kit. | Tag `v2.0-rc1` (`7664c91`) |
| **Post-RC (`v2.0-rc2`) — Code-Splitting, Realtime `0036`, Live Smoke & UX Polish** | Route-level `React.lazy` (`index-*.js` turun `1,102 kB → ~272 kB`, `< 500 kB`, 0 warning); migrasi `0036` Supabase Realtime (`4` tabel RLS-scoped, two-tab E2E `0` leak); Live HTTPS Smoke Test di `https://peopleinsight.vercel.app`; serta **Beginner-Friendly UX Polish** (5 grup sidebar lugas, Panduan Mulai Cepat HR, Aksi Cepat ESS, 4-Step Payroll Bar, `friendlyErrors.ts`, guard akun belum tertaut bebas HTTP 406/400, favicon Prussian-Celadon, dan sinkronisasi timezone dinamis). | **G15-D COMPLETE (`v2.0-rc2`)** |

---

## 2. Rekap Bukti Terpisah Release Candidate `v2.0-rc2`

| Verification Gate | Hasil Terverifikasi (`v2.0-rc2`) | Status |
|---|---|---|
| **`PASS STATIC & BUNDLE`** | `npm run lint` (EXIT 0), `npm run typecheck` (EXIT 0), `npm run build` (EXIT 0); entry chunk `dist/assets/index-*.js` **`< 500 kB`** (`~272 kB` raw / `~84 kB` gzip, `0` warning `> 500 kB`); `0` `service_role`, `0` hardcoded JWT, `0` `eval`/`dangerouslySetInnerHTML`, `0` `"akademik"` pada `src/` & `dist/` | **PASS** |
| **`PASS MOCKED UNIT`** | `npx vitest run`: **`30 / 30` file, `142 / 142` tes PASS** (`133` baseline RC1 + `4` Realtime + `5` UX Polish/FriendlyErrors/Unlinked Guards; `0` failed, `0` unhandled errors) | **PASS** |
| **`PASS DEPENDENCY AUDIT`** | `npm audit --omit=dev`: **`0` vulnerabilities** (info/low/moderate/high/critical = 0) | **PASS** |
| **`PASS LIVE DATABASE, REALTIME & DR`** | **`36/36`** migrasi (`0001–0036`), **`78/78`** RLS (`100%`), **`203/203`** safe `SECURITY DEFINER` (`100%`), **`4/4`** Storage privat, **`4/4`** tabel `supabase_realtime`, **`0`** unvalidated constraints (`public`), `8/8` cross-milestone SQL acceptance, Live Two-Tab Realtime E2E (`~1,72 dtk`, `crossCompanyLeak = 0`), `pg_dump --schema-only` `EXIT=0` | **PASS** |
| **`PASS LIVE HTTPS SMOKE TEST`** | Verifikasi read-only pada `https://peopleinsight.vercel.app` ([G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md)): SPA Deep-Link HTTP `200 OK`, tema Prussian & Celadon aktif, Realtime badge `Live` (`SUBSCRIBED`), Audit Reliabilitas live **`HEALTHY`** (`78/78` RLS, `203/203` SECDEF, `4` bucket privat, `0` dead-letter), blokir RBAC `/403` `3/3` pada Mobile `390×844`. *(2 temuan UX unlinked employee HTTP 406/400 & warna favicon dari smoke test telah ditutup di `v2.0-rc2`.)* | **PASS (Infra/Security)** |

---

## 3. Catatan Kesiapan Operasional Akhir

1. **Kode & Skema (`v2.0-rc2`):** Seluruh kode frontend (termasuk code-splitting `< 500 kB`, Realtime Live Sync, Beginner-Friendly UX, dan perbaikan guard unlinked employee dari temuan smoke test) telah terverifikasi bersih di repositori lokal.
2. **Langkah Pemilik Selanjutnya (Opsional saat Siap Rilis Update ke Cloud):** Push commit `v2.0-rc2` ke repositori deployment pemilik dan jalankan seeding data operasional demo (`PI-001` s.d. `PI-004`, departemen, lokasi kantor, komponen gaji, dan absensi sintetis Nov 2026) pada Supabase remote sesuai [G15_D_STAGING_DEPLOYMENT_RUNBOOK.md](./G15_D_STAGING_DEPLOYMENT_RUNBOOK.md).
