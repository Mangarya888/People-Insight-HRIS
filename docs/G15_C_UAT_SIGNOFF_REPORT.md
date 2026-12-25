# G15-C — Official Full System UAT Sign-Off Report

**Project:** PeopleInsight HRIS 2.0 (`GRP-E2E`, `PI-HQ` IDR `Asia/Makassar`, `PI-SG` SGD `Asia/Singapore`)  
**Milestone:** `G15-C` — Full System UAT (Feature Freeze, Cross-Module E2E & Sign-Off)  
**Baseline Akhir Lokal:** `35/35` migrasi (`0001–0034` utuh + `0035` bugfix P1 UAT), `78/78` RLS, `203/203` safe `SECURITY DEFINER`, `4/4` Storage privat, `0` unvalidated constraints, `133/133` Vitest  
**Keputusan Akhir:** **G15-C COMPLETE — Local UAT LULUS 100%; belum dideploy ke produksi; siap masuk G15-D Staging & Production Readiness**

---

## 1. Ringkasan Bukti Terpisah Semua Verification Gates

| # | Gate | Hasil Aktual | Status |
|---|---|---|---|
| 1 | **`PASS STATIC`** | **3 / 3** (`npm run lint`, `npm run typecheck`, `npm run build` EXIT 0) | **PASS** |
| 2 | **`PASS MOCKED UNIT`** | **133 / 133** (`28 / 28` file Vitest, 0 failed, 0 errors) | **PASS** |
| 3 | **`PASS LIVE DATABASE` (Cross-Milestone Regression)** | **8 / 8** skrip SQL acceptance `G15-B.1` s.d. `G15-B.6` (`EXIT=0`, `BEGIN ... ROLLBACK`); `35/35` migrasi, `78/78` RLS, `203/203` `SECURITY DEFINER` aman (`SET search_path = ''`), `4/4` bucket Storage privat, `0` unvalidated constraints | **PASS** |
| 4 | **`PASS AUTHENTICATED` & Cross-Domain UAT** | **8 / 8** journeys (`UAT-01` s.d. `UAT-08`) menggunakan HS256 JWT nyata + `ANON_KEY` lintas 9 persona (`P0, P1, P3, P4, P5, P6, P7, P8, P9`) + `ANON` (termasuk cross-company Storage denial, SSRF block, SoD, delegation, offboarding-to-settlement) | **PASS** |
| 5 | **`PASS VISUAL QA & RUNTIME DIAGNOSTICS`** | **24 / 24** cek 4 viewport (`1440/1280/768/390px`) pada 8 halaman inti (Prussian & Celadon): **`0` horizontal overflow**, **`0` header overflow**, **`0` console errors**, **`0` page exceptions**, **`0` unexpected HTTP errors**, **`0` remote `supabase.co` requests**, **`0` `"akademik"`**, **`0` static `WITA`** | **PASS** |
| 6 | **Phase C Cleanup & Restoration** | Seluruh 20 tabel uji kembali tepat ke row count pra-UAT (`employees=7`, `contracts=7`, `offboardings=0`, `attendances=86`, `payroll_periods=2`, `payroll_records=6`, `nov2026_hq_net=28250000`, `outbox=0`, `keys=0`, `audits=0`); proses sementara Vite (`5175`) & Chrome CDP (`9222`) berhenti (`0 Listen`) | **PASS** |

---

## 2. Status Defect & Risiko Tersisa

- **Defect Terbuka:** **`0` P0**, **`0` P1**, **`0` P2**, **`0` P3**.
- **Defect Ditemukan & Ditutup Saat UAT:** `DEF-G15C-01` (P1 — auto-provision `person` & kontrak awal saat onboarding karyawan baru via `0035`) dan `DEF-G15C-02` (P1 — timezone dinamis di `AdminApprovalMonitoringPage.tsx`), keduanya **CLOSED** dan telah lulus re-verifikasi penuh.

---

## 3. Pernyataan Kesiapan & Stop Condition

- **Status Resmi:** **G15-C COMPLETE — Local Full-System UAT lulus penuh**.
- **Peringatan Non-Produksi:** Aplikasi **belum dideploy ke staging maupun produksi** (masih pada lingkungan lokal terisolasi `127.0.0.1`), seluruh data adalah data sintetis (`GRP-E2E`, `PI-HQ`, `PI-SG`), dan fitur pajak/BPJS/CPF/bank CSV/webhook adalah simulasi non-filing.
- **Rekomendasi Langkah Berikutnya:** Checkpoint Git lokal (`v2.0-g15-c-uat-signoff`) lalu lanjut ke **G15-D Staging & Production Readiness** setelah review pemilik proyek.
