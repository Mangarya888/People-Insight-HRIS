# PeopleInsight Enterprise HRIS — G15-B.1 Payroll Test Report

> **Tanggal Eksekusi:** 20 Desember 2026 (`Asia/Makassar` / WITA)  
> **Lingkungan:** PostgreSQL `17.12` (`127.0.0.1:54322`) · Supabase Lokal (`127.0.0.1:54321`) · Vite Lokal (`127.0.0.1:5173`, `--mode test`) · Chrome `159.0.8154.112` (`127.0.0.1:9222`, profil uji terpisah) · Anggaran `Rp0`  
> **Pemisahan Bukti Ketat:** Static Analysis, Mocked Unit Tests, Live PostgreSQL, Authenticated Runtime, dan Browser E2E dilaporkan terpisah tanpa pencampuran.

---

## 1. Ringkasan Eksekutif Pengujian

| Kategori Pengujian | Klasifikasi Bukti | Hasil Aktual | Catatan Kunci |
|---|---|---|---|
| **Migrasi `0001`–`0027` & Idempotensi `0027` (2×)** | `PASS LIVE DATABASE` | **`27/27 PASS`** | `52/52` RLS tabel, `147/147` `SECURITY DEFINER` (`search_path=""`), `4/4` bucket privat, `0` constraint invalid |
| **Seluruh Skrip SQL Acceptance (`supabase/tests/*.sql`)** | `PASS LIVE DATABASE` | **`19/19 PASS`** | Termasuk `g15b1_payroll_e2e_acceptance.sql` baru + seluruh regresi G1–G14.1 (`0 FAIL`) |
| **Multi-Session PostgreSQL Concurrency + `pg_locks`** | `PASS LIVE DATABASE` | **`8/8 PASS`** | `0` deadlock (`40P01`), `0` duplikasi, `matches_canonical_key=t`, `PRE_BASELINE === POST_BASELINE` |
| **Authenticated 9-Persona RBAC, Multi-Company & Storage** | `PASS AUTHENTICATED` | **`42/42 PASS`** | Real JWT + `ANON_KEY`, `0` bypass `service_role`, `4/4` bucket privat terblokir bagi Finance (`P3`) |
| **Real Chrome 159 Browser E2E (7 Journeys)** | `PASS BROWSER E2E` | **`23/23 PASS`** *(Part 1: 8/8 + Part 2: 15/15)* | `0` non-localhost calls, `0` HTTP 4xx/5xx, `0` console/page errors, auto-finalize & PDF preview/download live |
| **Visual QA 4 Viewport (`1440`/`1280`/`768`/`390` px)** | `PASS BROWSER E2E` | **`16/16 PNG PASS`** | `0` horizontal overflow, `0` broken images; `DEF-G15B1-09` (`1280px`) & `DEF-G15B1-10` diperbaiki & diverifikasi ulang |
| **Lint & Strict TypeScript (`eslint`, `tsc`)** | `PASS STATIC` | **`PASS (0 errors)`** | `npm run lint` exit `0`, `npm run typecheck` exit `0` |
| **Vitest Unit Tests (Mocked Supabase)** | `PASS MOCKED UNIT TEST` | **`23/23 file / 111/111 tes PASS`** | Termasuk `tests/unit/g15b1-payroll-e2e.test.tsx` (`3` tes baru) |
| **Production Bundle Build (`tsc -b && vite build`)** | `PASS STATIC` | **`PASS (exit 0)`** | Build bersih tanpa error |

---

## 2. Detail Pengujian Live PostgreSQL (`19/19 SQL Acceptance`)

Seluruh 19 skrip dijalankan menggunakan `psql -X -v ON_ERROR_STOP=1` terhadap PostgreSQL `17.12` lokal (`127.0.0.1:54322`) **setelah** `PI-HQ` (`2026-11` `IDR`) dan `PI-SG` (`2026-11` `SGD`) memiliki payroll `finalized` persisten:

| Skrip SQL | Waktu | Hasil |
|---|---|---|
| `g1_rls_acceptance.sql` | `198ms` | `PASS LIVE DATABASE` |
| `g2_rls_acceptance.sql` | `108ms` | `PASS LIVE DATABASE` |
| `g3_rls_acceptance.sql` | `158ms` | `PASS LIVE DATABASE` |
| `g4_rls_acceptance.sql` | `210ms` | `PASS LIVE DATABASE` |
| `g5_rls_acceptance.sql` | `175ms` | `PASS LIVE DATABASE` |
| `g6_manager_leave_acceptance.sql` | `275ms` | `PASS LIVE DATABASE` |
| `g7_leave_policy_acceptance.sql` | `235ms` | `PASS LIVE DATABASE` |
| `g8_attendance_corrections_acceptance.sql` | `162ms` | `PASS LIVE DATABASE` |
| `g8_overtime_acceptance.sql` | `122ms` | `PASS LIVE DATABASE` |
| `g8_scheduling_acceptance.sql` | `102ms` | `PASS LIVE DATABASE` |
| `g8_workforce_analytics_acceptance.sql` | `115ms` | `PASS LIVE DATABASE` |
| `g13b_organization_acceptance.sql` | `191ms` | `PASS LIVE DATABASE` |
| `g13c_rbac_acceptance.sql` | `269ms` | `PASS LIVE DATABASE` |
| `g13c2_operational_enforcement_acceptance.sql` | `753ms` | `PASS LIVE DATABASE` |
| `g13c2_security_regression.sql` | `114ms` | `PASS LIVE DATABASE` |
| `g13d_approval_acceptance.sql` | `457ms` | `PASS LIVE DATABASE` |
| `g14_multi_company_acceptance.sql` | `136ms` | `PASS LIVE DATABASE` |
| `g14_1_security_regression.sql` | `408ms` | `PASS LIVE DATABASE` |
| **`g15b1_payroll_e2e_acceptance.sql` (BARU)** | `215ms` | **`PASS LIVE DATABASE`** |

### Cakupan Verifikasi `g15b1_payroll_e2e_acceptance.sql`
1. **Rekonsiliasi Formula Manual PRD M07:** `4.000.000 + 300.000 + (20 × 25.000) + 250.000 + 500.000 - 150.000 = 5.400.000` (exact integer match).
2. **Aturan Kelayakan & Hari Hadir:** Karyawan non-aktif (`end_date < period_start`) dieksklusi; check-in Sabtu non-jadwal dieksklusi; telat & incomplete check-in dihitung; lembur otomatis terverifikasi terintegrasi dan terkunci (`is_locked_in_payroll = true`).
3. **`DEF-G15B1-02` (`PAY-05`):** Perubahan `salary_components` pra-finalisasi otomatis disinkronkan saat `finalize_payroll`, sementara edit manual `bonus`/`deduction`/`overtime_manual_adjustment` tetap terjaga.
4. **`DEF-G15B1-03`:** `finalize_payroll` ditolak (`APPROVAL_REQUIRED`) selama `approval_instance` masih `pending`/`returned`; alur lengkap `submit -> returned -> resubmit -> approved` di Enterprise Approval Engine otomatis memfinalisasi payroll secara atomik; retry `p_idempotency_key` mengembalikan instance yang sama tanpa duplikasi.
5. **`DEF-G15B1-04`:** Trigger `BEFORE UPDATE` menolak reopen `finalized -> draft`, mutasi kolom finansial/snapshot, dan rollback `paid -> unpaid` (`INVALID_STATUS`).
6. **`DEF-G15B1-06`:** Mutasi lintas `current_active_company_id()` ditolak dengan `FORBIDDEN`.

---

## 3. Detail Pengujian Browser E2E & Visual QA (Chrome `159.0.8154.112`)

Seluruh pengujian dijalankan pada browser Chrome nyata tanpa mock API terhadap Vite `127.0.0.1:5173` → Supabase `127.0.0.1:54321` → PostgreSQL `127.0.0.1:54322`:

| Journey | Persona | Skenario Terverifikasi di Browser Nyata | Viewport PNG Terverifikasi | Hasil |
|---|---|---|---|---|
| **J1** | `P1` (`PI-HQ` Admin/HR) | Muat draft `2026-11` (`Rp28.100.000`), search `PI-001`, modal konfirmasi `PAY-04` (`Batal`), validasi klien `Potongan > Gross`, simpan penyesuaian `PI-001` (`+250k`/`-100k` → Total Net `Rp28.250.000`), tab `Komponen gaji (5)`, `Ajukan persetujuan` ke `payroll_default v1` | `1440px`, `1280px` *(re-verified pasca `DEF-G15B1-09`)*, `768px`, `1440px` (salary tab) | **`PASS BROWSER E2E`** |
| **J2** | `P3` (`Finance Approver`) | `/admin/employees` → `/403`; `/admin/payroll` memverifikasi SoD (tanpa tab `Komponen gaji`, tanpa `Generate draft`); `/employee/approvals` → `Enterprise Inbox` → **`Setujui`** → auto-finalize atomik `0027`; `/admin/payroll` → **`Tandai dibayar (simulasi)`** `PI-001`; modal **`Pratinjau PDF`** (`iframe[src^="blob:"]`) | `1440px` (pending), `1440px` (finalized pasca `DEF-G15B1-10`), `1440px` (PDF preview modal) | **`PASS BROWSER E2E`** |
| **J3** | `P5` (`PI-001` Employee) | `/employee/payroll` menampilkan slip final & `Dibayar (Simulasi)` (`Net Rp9.100.000`, `Bonus Rp250.000`, `Potongan -Rp100.000`), modal **`Pratinjau PDF`** menampilkan dokumen `jsPDF` lengkap dengan watermark **`SIMULASI`** (tanpa NIK/rekening), **`Unduh slip PDF`** | `1440px`, `768px`, `390px`, `390px` (PDF preview modal) | **`PASS BROWSER E2E`** |
| **J4** | `P8` (`SG-001` Employee `PI-SG`) | `/employee/payroll` menampilkan slip final & `Dibayar (Simulasi)` strictly **`SGD`** (`Take-home pay SGD 5.550`, `Bonus SGD 200`, `Potongan -SGD 50`, `0` simbol `Rp`) | `390px` | **`PASS BROWSER E2E`** |
| **J5** | `P9` (Dual-Company Admin) | `/admin/payroll` switch `PI-HQ (IDR)` → `PI-SG (SGD)`: cache `IDR` bersih seketika, tampil `SGD 12.600` gross / `SGD 12.550` net (`Integer SGD`, `Ringkasan per Departemen (SGD)`, `SG-001` & `SG-ADM`, `0` baris `PI-HQ`) | `1440px` | **`PASS BROWSER E2E`** |
| **J6** | `P0` (`super_admin`) | `/admin/group-dashboard` memisahkan `Mata Uang IDR (1 perusahaan): Rp28.250.000` & `Mata Uang SGD (1 perusahaan): SGD 12.550` (tanpa penjumlahan lintas mata uang); `/admin/analytics` menampilkan grafik `Payroll gross bulanan` `2026-11` live (`Rp28,35 jt`) | `1440px` (group), `1280px` (group), `1440px` (analytics chart) | **`PASS BROWSER E2E`** |
| **J7** | `P4` (`Dept Manager`) & `P6` (`Employee`) | Navigasi langsung ke `/admin/payroll` ditolak dan dialihkan ke `/403` | N/A (redirect `/403`) | **`PASS BROWSER E2E`** |

### Telemetri Browser & Penutupan Lingkungan
- **Permintaan non-localhost:** `0`
- **HTTP 4xx / 5xx (non-favicon):** `0`
- **Console errors / Uncaught page exceptions:** `0` / `0`
- **Horizontal overflow (`scrollWidth > innerWidth + 2`) pada seluruh 16 PNG (`1440`/`1280`/`768`/`390` px):** `0`
- **Status pasca-eksekusi:** `PORT_5173_LISTEN = False`, `PORT_9222_LISTEN = False`.
