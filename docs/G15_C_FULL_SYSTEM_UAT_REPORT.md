# G15-C — Full System UAT Report (Cross-Module E2E, Persona Matrix & Visual QA)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-C` — Full System User Acceptance Testing (Feature Freeze)  
**Baseline Masuk G15-C:** Git `16dce97` (`v2.0-g15-b6-complete`, `34/34` migrasi, `78/78` RLS, `202/202` `SECURITY DEFINER`, `133/133` Vitest)  
**Environment:** Local Isolated Dev (`127.0.0.1:5175` → `127.0.0.1:54321`, PostgreSQL `127.0.0.1:54322`, Chrome CDP `127.0.0.1:9222`; **`0` request ke remote `supabase.co`**)  
**Status:** **G15-C COMPLETE** *(local UAT lulus penuh; belum dideploy ke produksi; siap masuk G15-D Staging & Production Readiness)*

---

## 1. Full Cross-Milestone SQL Acceptance Regression (`G15-B.1` s.d. `G15-B.6`)

Seluruh 8 skrip SQL acceptance dijalankan terhadap PostgreSQL lokal `54322` dalam `BEGIN ... ROLLBACK` (0 mutasi persisten), baik sebelum maupun sesudah perbaikan P1 UAT (`0035`):

| # | Skrip SQL Acceptance | Milestone | Rollback Aman | Exit Code | Status |
|---|---|---|---:|---:|---|
| 1 | `supabase/tests/g15b1_payroll_e2e_acceptance.sql` | G15-B.1 (Payroll Core) | `true` | `0` | **PASS** |
| 2 | `supabase/tests/g15b2_analytics_etl_reporting_acceptance.sql` | G15-B.2 (Analytics & ETL) | `true` | `0` | **PASS** |
| 3 | `supabase/tests/g15b3_rbac_delegation_approval_acceptance.sql` | G15-B.3 (RBAC, Delegation, Approval) | `true` | `0` | **PASS** |
| 4 | `supabase/tests/g15b4_core_hr_lifecycle_acceptance.sql` | G15-B.4 (Core HR, EXP-1..3) | `true` | `0` | **PASS** |
| 5 | `supabase/tests/g15b4_attendance_shift_acceptance.sql` | G15-B.4 (Attendance, GPS, Shift, EXP-4) | `true` | `0` | **PASS** |
| 6 | `supabase/tests/g15b5_prorata_statutory_acceptance.sql` | G15-B.5 (Prorata, PPh 21 TER, BPJS & SG) | `true` | `0` | **PASS** |
| 7 | `supabase/tests/g15b5_offcycle_revision_bank_acceptance.sql` | G15-B.5 (Off-Cycle, Revision SoD, Bank CSV) | `true` | `0` | **PASS** |
| 8 | `supabase/tests/g15b6_integration_reliability_acceptance.sql` | G15-B.6 (Outbox, DLQ, API Keys, Audit) | `true` | `0` | **PASS** |

---

## 2. Hasil 8 Cross-Domain UAT Business Journeys (`UAT-01` s.d. `UAT-08`)

Seluruh perjalanan dieksekusi dengan **HS256 JWT nyata + `ANON_KEY`** (tanpa bypass `service_role`) dan Chrome CDP terhadap Vite lokal terisolasi (`5175`):

| ID | Business Journey | Persona | Bukti Aktual Terverifikasi | Status |
|---|---|---|---|---|
| **UAT-01** | Hire-to-Pay End-to-End (`PI-HQ` IDR) | `P1`, `P3` | Onboard `UAT-HQ-01` → auto-provision `person` & kontrak (`contract=1` via `0035`) → komponen gaji & profil pajak `ID`/`K/1` → prorata & TER B (`141.129`) → lock attendance `2026-10` → generate payroll & compute statutory (`TER B 86.246`, `BPJS Kes 82.500`, `locked=true`) → submit Approval Engine → `P3` Finance Approver approve & finalize (`finalized`) → synthetic Bank Batch CSV (`SIMULATION_ONLY`, SHA-256 `6fbad29a…`) → Payslip PDF v2 preview `blob:` terverifikasi di Chrome. | **PASS** |
| **UAT-02** | Multi-Country `PI-SG` SGD & Dual-Company `P9` | `P9`, `P7`, `P8` | `P9` berpindah `PI-HQ` (`Asia/Makassar`, IDR) → `PI-SG` (`Asia/Singapore`, SGD) di topbar Chrome tanpa kebocoran data HQ (`p9SwitchSg=true`); payroll `PI-SG` memakai SG statutory simulasi (`sgCpf=1400`, `sgIdTax=0`, `0` BPJS ID); `P7` & `P8` memperoleh `0` baris `PI-HQ`. | **PASS** |
| **UAT-03** | Delegation, Leave & SoD Governance | `P1`, `P4`, `P5`, `P6` | Delegasi `P6` (`department_manager`) → `P5` (`leave.approve`, dept ENG) → `P4` ajukan cuti → `P4` self-approve ditolak (`400`) → `P5` memproses di inbox via delegasi (`viaDel=true`, `200`) → Decision History (`2` log, memuat `acted_via_delegation_id`) & Notifikasi (`2` baris) sinkron. | **PASS** |
| **UAT-04** | Bulk Transfer, Anti-Cycle & Offboarding-to-Settlement | `P1`, `P4`, `P6` | Preview siklus atasan melingkar (`PI-003 -> PI-001`) diblokir (`cycleBlocked=true`); commit transfer `UAT-HQ-01` (`ENG → OPS`) replay idempoten (`xferReplay=true`, `0` duplikat); offboarding efektif `2026-12-22` menutup kontrak (`contractClosedTo=2026-12-22`); Final Settlement (`0033`) menghasilkan net `Rp8.910.000` dengan riwayat kontrak tetap terjaga. | **PASS** |
| **UAT-05** | Controlled Revision Run & Analytics ETL Sync | `P0`, `P1`, `P3` | Revision run append-only atas periode final Nov 2026: `P1` self-approve ditolak (`400 SOD_VIOLATION`) → `P3` approve (`200 finalized`); total net Nov 2026 tetap **`28.250.000`** (100% immutable); `refresh_attendance_facts` (`200`) & `get_group_workforce_headcount` (`hqIndiv=5`, `hqContracts=5`) sinkron. | **PASS** |
| **UAT-06** | Integration Outbox, DLQ Replay, API Key & Reliability Audit | `P1` | Emit `UAT06-EVT-HQ` → claim (`FOR UPDATE SKIP LOCKED`) → 3× gagal → `dead_letter` → replay (`pending`) → re-claim & `delivered`; synthetic API key `pi_sim_…` diverifikasi (`valid=true`), `0` plaintext di DB (`zeroPlaintext=true`), revoke (`KEY_REVOKED`); `run_system_reliability_audit` mengembalikan **`healthy`** (`100%` RLS, `100%` `SECURITY DEFINER`, `4` bucket privat, `0` unvalidated constraints). | **PASS** |
| **UAT-07** | Security & Negative Penetration Matrix | `ANON`, `P1`, `P4`, `P7`, `P8` | `ANON` ditolak `401`; direct REST write ditolak `403` (`payroll_records`, `integration_outbox_events`); parameter tampering (`P4` offboarding, `P7` cross-company statutory) ditolak `400`; SSRF `169.254.169.254` ditolak `400`; cross-company signed URL pada Storage privat `employee-documents` (`P7` & `P8` mengakses file `P4`) ditolak (`signedURL=false`), direct public GET ditolak `400`. | **PASS** |
| **UAT-08** | Full-App Visual QA Sweep (4 Viewport, Prussian & Celadon) | `P1`, `P4` | **24 / 24** cek halaman × viewport (Dashboard, Employees, Scheduling, Payroll, Approvals, Analytics, Integrations, ESS Dashboard, ESS Payroll pada `1440/1280/768/390px`): **`0` horizontal overflow**, **`0` header overflow**, **`0` `"akademik"`**, **`0` static `WITA`**, **`0` console errors**, **`0` page exceptions**, **`0` unexpected HTTP errors**, **`0` remote `supabase.co`**. | **PASS** |

---

## 3. Matriks Persona UAT (`P0–P9` + `ANON`)

| Persona | Akun Sintetis | Peran / Entitas | Cakupan UAT Terverifikasi | Hasil |
|---|---|---|---|---|
| `ANON` | *(tanpa JWT)* | Unauthenticated | `UAT-07` (`401` RPC, `400` public Storage) | **PASS** |
| `P0` | `super.e2e@peopleinsight.local` | Super Admin (`GRP-E2E`) | `UAT-05` (`get_group_workforce_headcount`) | **PASS** |
| `P1` | `admin.e2e@peopleinsight.local` | Company Admin (`PI-HQ`) | `UAT-01`, `UAT-03`, `UAT-04`, `UAT-05`, `UAT-06`, `UAT-07`, `UAT-08` | **PASS** |
| `P3` | `emp4.e2e@peopleinsight.local` | Finance Approver (`PI-HQ`) | `UAT-01` (approval & finalisasi payroll), `UAT-05` (SoD approve revision) | **PASS** |
| `P4` | `emp1.e2e@peopleinsight.local` | Employee (`PI-HQ`, `PI-001`) | `UAT-03` (leave & self-approve block), `UAT-07` (tamper block), `UAT-08` (ESS Visual QA) | **PASS** |
| `P5` | `emp2.e2e@peopleinsight.local` | Employee / Delegate (`PI-HQ`, `PI-002`) | `UAT-03` (delegated approval inbox & decision) | **PASS** |
| `P6` | `emp3.e2e@peopleinsight.local` | Dept Manager (`PI-HQ`, `PI-003`) | `UAT-03` (delegator), `UAT-04` (anti-cycle target) | **PASS** |
| `P7` | `admin.sg.e2e@peopleinsight.local` | Company Admin (`PI-SG`, `SG-ADM`) | `UAT-02` (SG payroll & isolation), `UAT-07` (cross-company RPC & Storage denied) | **PASS** |
| `P8` | `emp.sg.e2e@peopleinsight.local` | Employee (`PI-SG`, `SG-001`) | `UAT-02` (0 HQ payroll leak), `UAT-07` (cross-company Storage denied) | **PASS** |
| `P9` | `dual.e2e@peopleinsight.local` | Dual Admin (`PI-HQ` + `PI-SG`) | `UAT-02` (Chrome company switcher `PI-HQ ↔ PI-SG`, timezone & currency sync) | **PASS** |

---

## 4. Defect P1 yang Ditemukan & Ditutup Saat UAT (Feature Freeze Bugfix-Only)

Sesuai aturan G15-C, hanya **2 perbaikan defect P1 nyata** yang dilakukan dan langsung diuji ulang secara penuh (0 fitur baru ditambahkan, `0001–0034` tidak diubah):

| ID | Severity | Akar Penyebab | File Terdampak | Perbaikan | Bukti Uji Ulang | Status |
|---|---|---|---|---|---|---|
| **DEF-G15C-01** | **P1** | Migrasi `0030` mem-backfill `persons` & `employee_contracts` hanya untuk karyawan eksisting, sehingga karyawan baru hasil `admin_upsert_employee` memiliki `person_id = NULL` dan `0` kontrak aktif (`UAT-01` `contract=0`, `UAT-04` `contractClosedTo=undefined`). | `supabase/migrations/0035_g15c_uat_p1_employee_contract_autosync.sql` *(migrasi aditif bugfix-only; `0001–0034` utuh)* | Menambahkan trigger `AFTER INSERT ON public.employees` (`auto_provision_employee_person_contract`, `SECURITY DEFINER`, `SET search_path = ''`) khusus ketika `NEW.person_id IS NULL` agar `person` & kontrak awal otomatis terbuat tanpa bentrok pada caller rehire/explicit `person_id`. | `8/8` SQL acceptance (`B.1–B.6`) `EXIT=0`; `UAT-01` (`contract=1`) & `UAT-04` (`contractClosedTo=2026-12-22`) **PASS**; `203/203` `SECURITY DEFINER` aman. | **CLOSED** |
| **DEF-G15C-02** | **P1** | `AdminApprovalMonitoringPage.tsx` masih menampilkan label statis `Waktu (WITA)` / `Batas SLA (WITA)` dan `formatTimeWita` sehingga melanggar `UAT-08` (4 hit `WITA` pada `Approvals_1440` & `Approvals_390`) dan tidak mengikuti zona waktu perusahaan `PI-SG`. | `src/features/approvals/AdminApprovalMonitoringPage.tsx` | Mengganti seluruh `formatTimeWita` dan label `(WITA)` ke `formatTimeInTimezone(..., activeTimezone)` dan `(${activeTimezone})` berdasarkan `activeCompany.timezone`. | `lint`/`typecheck`/`build` EXIT 0; `133/133` Vitest PASS; `UAT-08`: **`24/24` cek, `0` `WITA`, `0` `"akademik"`, `0` overflow**. | **CLOSED** |
