# G15-D — Final Release Candidate Report (`v2.1.0`)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-D` + Master Audit 5-Layer Hardening & Brand Polish (`v2.1.0`)  
**Status Engineering (`v2.1.0`):** **RELEASE CANDIDATE `v2.1.0` VERIFIED — 20/20 Master Audit Items + Stage 4 Brand/Motion Complete (36 Migrations, 78/78 RLS, 203/203 SECDEF, 47/47 Vitest Suites / 182/182 Unit Tests, 0 Vulnerabilities, Entry Bundle < 500 kB)**  
**Status Live HTTPS (`https://peopleinsight.vercel.app`):** **INFRASTRUCTURE, SECURITY & REALTIME LIVE VERIFIED `HEALTHY`** *(belum dideploy ulang untuk delta lokal `v2.1.0`; menunggu persetujuan push/deploy pemilik serta seeding dataset operasional demo pada Supabase remote — lihat [G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md))*

---

## 1. Ringkasan Perjalanan Milestone (`G9` → `G15-D v2.1.0`)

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
| **G15-D (`v2.0-rc1` & `v2.0-rc2`) — Readiness, Realtime `0036` & Live Smoke** | Route-level `React.lazy` (`< 500 kB`), migrasi `0036` Supabase Realtime (`4` tabel RLS-scoped), Live HTTPS Smoke Test (`HEALTHY`), Beginner-Friendly UX Polish (5 grup sidebar, Panduan Mulai Cepat HR, Aksi Cepat ESS, 4-Step Payroll Bar, `friendlyErrors.ts`, guard unlinked account). | Tag `v2.0-rc1` + `G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` |
| **Sprint 1 (`P0`) — Hardening & Data Safety (7/7 Item)** | Filter `employee_id` di seluruh query ESS self-service; proteksi salah timpa gaji + pemisah ribuan; hapus hardcode offset `+08:00` & UTC date slice; ketahanan jaringan `TOKEN_REFRESHED` + deduplikasi login; paginasi admin `AdminPaginationFooter`; **HTTP Security Headers + CSP di `vercel.json`**. | Commit `52cc1de` (TDD Red → Green) |
| **Sprint 2A & 2B (`P1`) — WCAG AA, `<Modal>`, Token Cleanup, Group BI & Hygiene (8/8 Item)** | Kontras **WCAG 2.1 AA** (`--muted-foreground: #4E6470`); primitif **`<Modal>`** aksesibel (15 modal dimigrasi + skip-to-content link); **`0` hex hardcoded** di `src/features/**/*.tsx`; normalisasi BI Dashboard Grup (Presence/Late %, preset tahun dinamis, skeleton); pembersihan jargon internal & 100% KPI Bahasa Indonesia; `<PageTabs>`, `<ExportDropdown>`, `ChartCard` empty+`tableView`; validasi kalender CSV & konsolidasi error mapper. | Commit `3bea71e`, `4d1df9b` |
| **Sprint 3A & 3B (`P2`) — Mobile 390px, Executive SCR, Sidebar Slimming, Timezone & Modularisasi (5/5 Item)** | Touch target mobile **`44px`**, bottom nav `12px`, stacked cards ESS; **Executive SCR layout** (5 KPI inti + yardstick SLA & delta + insight di atas grafik) + Group `LineChart` + Rasio Lembur & Turnover; sidebar ramping (`Analitik Tenaga Kerja` terpadu ke `/admin/analytics?tab=workforce`, `Sistem & Pengaturan` collapsible) + filter Absensi & Izin; **`0` `formatTimeWita`**; **4 halaman admin raksasa (`>1.000` baris) dimodularisasi `< 500` baris**. | Commit `f3ecdfb`, `55c8d9a` (**20/20** Master Audit tuntas) |
| **Tahap 4 (`v2.1.0`) — Official BrandLogo SVG, Micro-Animations & Doc Sync** | Komponen **`BrandLogo.tsx`** SVG geometris resmi (Prussian & Celadon) pada Login, AppShell (light/dark), inline SVG favicon `index.html`, dan emblem vektor header **Payslip PDF v2**; micro-animations CSS murni (`pi-fade-in`, `pi-modal-in`, `pi-shimmer`, hover elevation, button press) patuh **`@media (prefers-reduced-motion: reduce)`**; sinkronisasi dokumen final `v2.1.0`. | **RELEASE CANDIDATE `v2.1.0` COMPLETE** |

---

## 2. Rekap Bukti Terpisah Release Candidate `v2.1.0`

| Verification Gate | Hasil Terverifikasi (`v2.1.0`) | Status |
|---|---|---|
| **`PASS STATIC & BUNDLE`** | `npm run typecheck` (EXIT 0), `npm run lint` (EXIT 0, **0 errors, 0 warnings**), `npm run build` (EXIT 0); entry chunk `dist/assets/index-*.js` **`< 500 kB`** (`~273 kB` raw / `~85 kB` gzip, `0` warning `> 500 kB`); **`0` hardcoded hex** di `src/features/**/*.tsx`, **`0` `formatTimeWita`** di `src/`, `0` `service_role`, `0` hardcoded JWT, `0` `eval`/`dangerouslySetInnerHTML`, `0` `"akademik"` pada `src/` & `dist/` | **PASS** |
| **`PASS MOCKED UNIT`** | `npm test` (`vitest run`): **`47 / 47` file, `182 / 182` tes PASS (`100%`)** — termasuk seluruh tes regresi G1–G15, Sprint 1–3B (`20/20` item Master Audit 5 lapis), dan Tahap 4 (`BrandLogo` + `prefers-reduced-motion` micro-animations) | **PASS** |
| **`PASS ARCHITECTURE & A11Y`** | 4 halaman admin raksasa dimodularisasi **`< 500` baris** (`AdminPayrollPage` 438, `AdminDataPage` 169, `AdminEmployeesPage` 337, `DelegatedApprovalsPage` 417); WCAG 2.1 AA `#4E6470`; 15 `<Modal>` fokus/Escape; mobile ESS `44px` touch target + stacked cards; HTTP Security Headers + CSP di `vercel.json`; zero dependensi animasi tambahan | **PASS** |
| **`PASS DEPENDENCY AUDIT`** | `npm audit --omit=dev`: **`0` vulnerabilities** (info/low/moderate/high/critical = 0) | **PASS** |
| **`PASS LIVE DATABASE, REALTIME & DR`** | **`36/36`** migrasi (`0001–0036` utuh tanpa perubahan), **`78/78`** RLS (`100%`), **`203/203`** safe `SECURITY DEFINER` (`100%`), **`4/4`** Storage privat, **`4/4`** tabel `supabase_realtime`, **`0`** unvalidated constraints (`public`), `8/8` cross-milestone SQL acceptance, Live Two-Tab Realtime E2E (`~1,72 dtk`, `crossCompanyLeak = 0`), `pg_dump --schema-only` `EXIT=0` | **PASS** |
| **`PASS LIVE HTTPS SMOKE TEST`** | Verifikasi read-only pada `https://peopleinsight.vercel.app` ([G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md](./G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md)): SPA Deep-Link HTTP `200 OK`, tema Prussian & Celadon aktif, Realtime badge `Live` (`SUBSCRIBED`), Audit Reliabilitas live **`HEALTHY`** (`78/78` RLS, `203/203` SECDEF, `4` bucket privat, `0` dead-letter), blokir RBAC `/403` `3/3` pada Mobile `390×844` | **PASS (Infra/Security)** |

---

## 3. Catatan Kesiapan Operasional Akhir

1. **Kode, Desain & Skema (`v2.1.0`):** Seluruh `20/20` temuan Master Audit 5 lapis serta poles identitas brand & micro-animations Tahap 4 telah terverifikasi bersih di repositori lokal tanpa mengubah migrasi `0001–0036` maupun menambah dependensi berbayar/berat.
2. **Langkah Pemilik Selanjutnya (Opsional saat Siap Rilis Update ke Cloud):** Push commit `v2.1.0` ke repositori deployment pemilik untuk menayangkan peningkatan keamanan header `vercel.json`, WCAG 2.1 AA, modularisasi, dan BrandLogo SVG ke Vercel, serta jalankan seeding data operasional demo (`PI-001` s.d. `PI-004`) pada Supabase remote sesuai [G15_D_STAGING_DEPLOYMENT_RUNBOOK.md](./G15_D_STAGING_DEPLOYMENT_RUNBOOK.md).
