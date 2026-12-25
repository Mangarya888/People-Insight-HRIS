# G15-D — Final Release Candidate Report (`v2.0-rc1`)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR, `PI-SG` SGD)  
**Milestone:** `G15-D` — Staging & Production Readiness Audit, Runbook & RC Sign-Off  
**Status Resmi:** **G15-D COMPLETE — Local Release Candidate `v2.0-rc1` Ready for Staging Provisioning**  
**Status Deployment Cloud:** **NOT DEPLOYED TO PRODUCTION** *(local isolated dev only; menunggu provisioning infrastruktur Staging/Prod dan persetujuan pemilik proyek)*

---

## 1. Ringkasan Perjalanan Milestone (`G9` → `G15-D`)

| Fase / Milestone | Cakupan Utama yang Diselesaikan | Bukti Utama |
|---|---|---|
| **G9 — Foundation Hardening** | Fondasi RBAC, absensi, cuti, lembur, koreksi absensi, shift & jadwal, dan audit migrasi awal. | Skema dasar + RLS + tes unit awal |
| **G15-A — Multi-Company Stabilization** | Hardening isolasi multi-company (`PI-HQ` vs `PI-SG`), perbaikan cross-tenant frontend/DB, dan regresi keamanan. | `G15_A_FINAL_ACCEPTANCE_REPORT.md` |
| **G15-B.1 — Payroll Core E2E** | Komponen gaji, draft/finalisasi immutable, multi-currency (`IDR`/`SGD`), dan integrasi approval payroll. | `g15b1_payroll_e2e_acceptance.sql` PASS |
| **G15-B.2 — Analytics, ETL & Reporting** | Fact table ETL idempoten, multi-domain analytics, Group Dashboard, dan ekspor CSV/XLSX/PDF aman. | `g15b2_analytics_etl_reporting_acceptance.sql` PASS |
| **G15-B.3 — Enterprise RBAC, Delegation & Approval Engine** | Workflow approval berversi, delegasi berbatas waktu & scope, SLA monitoring, decision history, dan notifikasi. | `g15b3_rbac_delegation_approval_acceptance.sql` PASS |
| **G15-B.4 — Core HR, Lifecycle, Attendance & Prussian-Celadon UI** | Migrasi `0030` & `0031`: kontrak efektif (`EXP-1`), bulk transfer + anti-siklus (`EXP-2`), undangan & offboarding (`EXP-3`), timezone perusahaan, GPS server-side, shift overnight, revisi jadwal berversi & locked period (`EXP-4`), serta desain resmi **Prussian & Celadon**. | Tag `v2.0-g15-b4-complete` (`31` migrasi, `12/12` E2E, `8/8` concurrency) |
| **G15-B.5 — Payroll Expansion & Compensation** | Migrasi `0032` & `0033`: prorata kontrak + locked attendance queue, PPh 21 TER (PP 58/2023) & BPJS (`ID`) vs SG Statutory Sim (`SG`), Off-Cycle THR/Final Settlement, Controlled Revision Runs + SoD, Bank Batch CSV sintetis (`SHA-256`), Payslip PDF v2. | Tag `v2.0-g15-b5-complete` (`33` migrasi, `25/25` SQL, `22/22` JWT, `6/6` concurrency) |
| **G15-B.6 — Enterprise Integration & System Reliability** | Migrasi `0034`: Transactional Outbox (`SKIP LOCKED`), Webhook SSRF-hardened, DLQ Replay, Synthetic API Keys (`0` plaintext), System Reliability Audit, konsol `/admin/integrations`, penutupan 2 polish P3 G15-B.4. | Tag `v2.0-g15-b6-complete` (`34` migrasi, `78/78` RLS, `133/133` Vitest) |
| **G15-C — Full System UAT (Feature Freeze)** | Regresi lintas milestone `8/8` SQL (`B.1–B.6`), `8/8` cross-domain UAT (`UAT-01..UAT-08`) lintas `P0–P9` + `ANON`, penutupan 2 bugfix P1 (`0035` auto-provision kontrak & timezone `AdminApprovalMonitoringPage`), `24/24` Visual QA 4 viewport (`0` overflow/error). | Tag `v2.0-g15-c-uat-complete` (`35` migrasi, `203/203` SECDEF, `0` defect terbuka) |
| **G15-D — Staging & Production Readiness Audit** | Static security & bundle hygiene audit (`0` `service_role`/JWT/`eval`/`akademik`), `npm audit --omit=dev` (`0` vulnerabilities), `.env.example` placeholder contract, DB DR `pg_dump --schema-only` (`EXIT=0`, `2,52 MB`, `78` tabel), Reliability Audit `healthy` (`PI-HQ` & `PI-SG`), serta Staging Runbook & Readiness Kit. | **G15-D COMPLETE (`v2.0-rc1`)** |

---

## 2. Rekap Bukti Terpisah Release Candidate `v2.0-rc1`

| Verification Gate | Hasil Terverifikasi | Status |
|---|---|---|
| **`PASS STATIC`** | `npm run lint` (EXIT 0), `npm run typecheck` (EXIT 0), `npm run build` (EXIT 0); `0` `service_role`, `0` hardcoded JWT, `0` `eval`/`dangerouslySetInnerHTML`, `0` `"akademik"` pada `src/` & `dist/` | **PASS** |
| **`PASS MOCKED UNIT`** | `npx vitest run`: **`28 / 28` file, `133 / 133` tes PASS** (0 failed, 0 errors) | **PASS** |
| **`PASS DEPENDENCY AUDIT`** | `npm audit --omit=dev`: **`0` vulnerabilities** (info/low/moderate/high/critical = 0) | **PASS** |
| **`PASS LIVE DATABASE & DR`** | **`35/35`** migrasi (`0001–0035`), **`78/78`** RLS, **`203/203`** safe `SECURITY DEFINER`, **`4/4`** Storage privat, **`0`** unvalidated constraints, **`8/8`** cross-milestone SQL acceptance (`B.1–B.6`), `pg_dump --schema-only` `EXIT=0` (`2.515.982` bytes, temp removed), Reliability Audit `healthy` (`PI-HQ` & `PI-SG`) | **PASS** |
| **`PASS AUTHENTICATED & UAT`** | `8/8` cross-domain UAT (`UAT-01..UAT-08`) + `24/24` Visual QA (`1440/1280/768/390px`, `0` overflow/errors) lintas `ANON, P0–P9` (HS256 JWT + `ANON_KEY`) | **PASS** |
| **Defect Register Global** | **`0` P0 / `0` P1 / `0` P2 / `0` P3 terbuka** | **PASS** |

---

## 3. Pemisahan Tegas: Local Engineering Readiness vs Production Go-Live

- **Local Engineering Readiness (`v2.0-rc1`): READY FOR STAGING PROVISIONING.** Seluruh kode, skema migrasi `0001–0035`, mekanisme keamanan RLS/SoD/SSRF/zero-plaintext, suite pengujian otomatis, dan runbook operasional telah terverifikasi pada lingkungan lokal terisolasi.
- **Live Production Go-Live: NOT DEPLOYED — AWAITING STAGING INFRA & OWNER SIGN-OFF.** Belum ada deployment cloud (`supabase link` / `git push` / Vercel deploy tidak dijalankan), dan seluruh prasyarat eksternal pada Bagian 2 [G15_D_PRODUCTION_READINESS_AUDIT.md](./G15_D_PRODUCTION_READINESS_AUDIT.md) wajib dipenuhi sebelum Go-Live.
