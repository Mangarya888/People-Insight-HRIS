# G15-B.6 — Final Acceptance Report (Enterprise Integration & System Reliability)

**Project:** PeopleInsight HRIS 2.0 (Enterprise Multi-Company HRIS — `GRP-E2E`, `PI-HQ` IDR, `PI-SG` SGD)  
**Baseline Git Sebelum G15-B.6:** `ebd8f9f` (tag `v2.0-g15-b5-complete`)  
**Target Milestone:** `G15-B.6` — Enterprise Integration & System Reliability (Transactional Outbox + DLQ, Scoped Synthetic API Keys Zero Plaintext, System Reliability Audit, Konsol UI Prussian & Celadon, Penutupan 2 Polish P3 G15-B.4)  
**Status Akhir:** **G15-B.6 COMPLETE** *(local isolated dev — **belum production-ready dan belum dideploy**; tanpa panggilan webhook/API eksternal riil)*

---

## 1. Bukti Terpisah Seluruh 7 Verification Gates

| # | Gate | Hasil Aktual | Rincian Bukti Terverifikasi | Status |
|---|---|---|---|---|
| 1 | **`PASS STATIC`** | **3 / 3** | `npm run lint` (EXIT 0), `npm run typecheck` (EXIT 0), `npm run build` (`vite build`, EXIT 0). | **PASS** |
| 2 | **`PASS MOCKED UNIT`** | **133 / 133** (`28 / 28` file) | `npx vitest run`: seluruh 27 file regresi eksisting + `4/4` tes baru `tests/unit/g15b6-integrations-reliability-ui.test.tsx` lulus 100% (0 failed, 0 errors). | **PASS** |
| 3 | **`PASS LIVE DATABASE`** | **8 / 8** SQL Acceptance | `supabase/tests/g15b6_integration_reliability_acceptance.sql` (`T01–T08`, `BEGIN ... ROLLBACK`) PASS. Baseline aktual PostgreSQL `54322`: **`34/34`** migrasi, **`78/78`** tabel RLS aktif, **`202/202`** fungsi `SECURITY DEFINER` aman (`SET search_path = ''`), **`4/4`** bucket Storage privat, **`0`** unvalidated constraints, Nov 2026 final utuh (`28.250.000` IDR). | **PASS** |
| 4 | **`PASS AUTHENTICATED`** | **10 / 10** JWT + `ANON_KEY` | `scratch/b6_phase_a_security.cjs` (`B6-SEC-01..10`) via HTTP nyata (`127.0.0.1:54321`) dengan HS256 JWT + `ANON_KEY` lintas `ANON, P0, P1, P3, P4, P5, P7, P8, P9`: isolasi `PI-HQ` vs `PI-SG`, non-admin (`P3/P4/P5/P8`) ditolak issue/revoke/replay, direct write ditolak `403`, SSRF diblokir `400`. | **PASS** |
| 5 | **`PASS CONCURRENCY`** | **4 / 4** (`pg_locks`) | `scratch/b6_phase_a_concurrency.cjs` (`C1–C4`): `C1` parallel `claim_outbox_events_for_delivery` (`FOR UPDATE SKIP LOCKED`, `worker1=2, worker2=2, overlap=0`), `C2` dup `emit_integration_event` (`advisory:ExclusiveLock waiting=1`, `rows=1 replay=true`), `C3` concurrent `replay_dead_letter_event` (`advisory:ExclusiveLock waiting=1`, `double_replay_blocked=true`), `C4` parallel HQ & SG audit (`distinct_companies=2`). | **PASS** |
| 6 | **`PASS BROWSER E2E & VISUAL QA`** | **5 / 5 E2E** + **9 / 9 Visual QA** | Isolated Vite `127.0.0.1:5175` → `127.0.0.1:54321` + Chrome CDP `9222`: `E2E-1..E2E-5` PASS, `0` request ke `supabase.co`, `0` console errors, `0` page exceptions, `0` unexpected HTTP errors (`1` expected negative `400` SSRF), `9/9` screenshot (`1440/1280/768/390px`) dengan **`0` horizontal overflow**, **`0` header overflow**, **`0` `"akademik"`**, **`0` static `WITA`**, palet Prussian & Celadon terverifikasi visual. | **PASS** |
| 7 | **`PERFORMANCE BENCHMARK`** | **4 / 4** Sub-ms (`0` disk read) | `EXPLAIN (ANALYZE, BUFFERS)`: `Q1` `integration_outbox_events` `0.066 ms`, `Q2` `integration_api_keys` `0.043 ms`, `Q3` `system_reliability_audits` `0.031 ms`, `Q4` `integration_delivery_attempts` `0.066 ms`, seluruhnya `shared hit` murni (`0` disk read). | **PASS** |

---

## 2. Status Defect Register & Kebersihan Baseline

- **Defect Terbuka:** **`0` P0**, **`0` P1**, **`0` P2**, **`0` P3** (`DEF-G15B4-UI-MINOR-01`, `DEF-G15B4-UI-MINOR-02`, dan `DEF-G15B6-01` seluruhnya **CLOSED**).
- **Kebersihan Lingkungan:** Seluruh data uji sintetis Phase A & Phase C telah dibersihkan (`outbox=0`, `attempts=0`, `endpoints=0`, `keys=0`, `audits=0`), periode final Nov 2026 utuh (`28.250.000` IDR), serta proses sementara Vite (`5175`) dan Chrome CDP (`9222`) telah dihentikan (`0 Listen`).

---

## 3. Batasan & Kondisi Berhenti (Stop Condition)

- Status proyek: **G15-B.6 COMPLETE pada lingkungan pengembangan lokal terisolasi (local isolated dev)**.
- Aplikasi **belum production-ready**, **belum dideploy** ke Vercel/remote Supabase, dan **tidak terhubung** ke webhook/API eksternal riil.
- Menunggu review pemilik proyek sebelum checkpoint Git lokal atau arahan berikutnya (G15-C belum dimulai).
