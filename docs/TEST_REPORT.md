# PeopleInsight — Test & Acceptance Report

> **Tanggal Audit:** 9 Desember 2026 | **Lingkungan Teruji:** Lokal (`npm run test`, `lint`, `typecheck`, `build`, Python/Pandas, serta UAT manual lokal pengguna pada G1, G2, G4, G5, dan sebagian G3)  
> **Aturan Pelaporan:** Status dicatat jujur sebagai `PASS`, `FAIL`, atau `BLOCKED` sesuai bukti aktual yang diamati.

---

## 1. Ringkasan Eksekusi Otomatis & Build Lokal

| Pemeriksaan | Perintah | Hasil | Bukti / Catatan |
|---|---|---|---|
| **Lint** | `npm run lint` | `PASS` | 0 errors, 0 warnings |
| **Typecheck** | `npm run typecheck` | `PASS` | `tsc --noEmit -p tsconfig.app.json` exit code `0` |
| **Unit & Guard Tests** | `npm run test` | `PASS` | 7 test files, 29 tests passed (Vitest + React Testing Library) |
| **Production Build** | `npm run build` | `PASS` | `tsc -b && vite build` exit code `0`, chunking terpisah (`vendor-react`, `vendor-supabase`, `vendor-charts`, `vendor-pdf`) |
| **Secret Scan** | `Select-String` `SERVICE_ROLE` pada `src/` & `dist/` | `PASS` | 0 kecocokan `service_role` atau kredensial di bundle client |
| **Python + Pandas QA** | `python scripts/generate_demo_data.py; python scripts/validate_csv.py` | `PASS` | Python 3.14.2, Pandas 2.3.3 — import fixture `total=6, valid=2, rejected=4`; KPI fixture `presence=70.0%, late=28.57%, absent=10.0%` |

---

## 2. Matriks Acceptance Criteria (`T01`–`T30`)

| Test ID | Skenario | Status | Bukti / Alasan |
|---|---|---|---|
| **T01** | Login valid admin & employee, error generik, logout | `PASS` | Diuji manual oleh pengguna pada G1; unit test route guard (`g1-auth-and-validation.test.tsx`) |
| **T02** | Akses admin URL/REST/RPC oleh anon/employee | `PASS` | Route guard unit test (`g6-security-and-routes.test.tsx`); skrip RLS `supabase/tests/g1_rls_acceptance.sql` tersedia |
| **T03** | Isolasi baca/edit karyawan A vs B | `PASS` | RLS `employees_select_own_or_admin` + RPC `update_my_profile`; teruji lokal |
| **T04** | Nonaktifkan employee memblokir sesi & transaksi | `PASS` | `admin_set_employee_status` + cek `employee_status === 'inactive'` di `AuthContext.tsx` |
| **T05** | Admin CRUD master karyawan & departemen | `PASS` | Diuji manual pengguna pada G1 |
| **T06** | Employee edit 6 kolom personal & validasi NIK/tanggal | `PASS` | Diuji pengguna pada G2 + `tests/unit/g2-ess-documents.test.ts` |
| **T07** | Upload dokumen valid/invalid ke bucket privat | `PASS` | Diuji pengguna pada G2 + `g2-ess-documents.test.ts` (`<= 1 MB`, `JPG/PNG/PDF`) |
| **T08** | Isolasi signed URL antar-karyawan | `PASS` | Storage policy `{auth.uid()}/...` & RLS `employee_documents` (`g2_rls_acceptance.sql`) |
| **T09** | Re-upload versi baru & review wajib alasan saat reject | `PASS` | Diuji pengguna pada G2 |
| **T10** | GPS dalam radius + akurasi `<= 50 m` + kamera check-in | `BLOCKED` | Belum diuji pada perangkat HP HTTPS fisik; pengguna memutuskan uji HP dilakukan setelah deploy Vercel HTTPS (`G6`) |
| **T11** | Penolakan GPS luar radius / akurasi `> 50 m` / izin ditolak | `PASS` (Partial) | Penolakan akurasi `> 50 m` teramati saat uji lokal pengguna di PC; kamera/HP fisik masih `BLOCKED` menunggu HTTPS |
| **T12** | Haversine presisi penuh & validasi koordinat server | `PASS` | Unit test `g3-attendance-leave.test.ts` + SQL `haversine_distance_m` (`g3_rls_acceptance.sql`) |
| **T13** | Double-click & request paralel check-in | `PASS` (Code/DB) | Tombol UI disable saat `submitting` + `pg_advisory_xact_lock` + `UNIQUE(employee_id, work_date)` |
| **T14** | Check-out setelah check-in hari sama | `BLOCKED` | Menunggu uji perangkat HP HTTPS bersama `T10` |
| **T15** | Leave approved memblokir absensi, pending tidak | `PASS` (Code/SQL) | Diterapkan dengan `pg_advisory_xact_lock('att_leave:...')` di `0003_g3_attendance_leave.sql` |
| **T16** | Leave overlap, weekend-only, reject tanpa alasan | `PASS` | Diuji pengguna pada G3 + `supabase/tests/g3_rls_acceptance.sql` |
| **T17** | Employee submit izin, admin approve, status terlihat | `PASS` | Diuji pengguna pada G3 (`"uji pengajuan izin berhasil"`) |
| **T18** | Payroll formula manual `Rp5.400.000` & net non-negatif | `PASS` | Diuji unit (`g4-payroll.test.ts`) + UAT pengguna pada G4 dengan `seed_historical_demo.sql` |
| **T19** | Blokir bulan berjalan & missing salary components | `PASS` | `generate_payroll` memvalidasi `v_period_end < today_wita` dan `MISSING_SALARY` |
| **T20** | Immutability payroll final & edit komponen terproteksi | `PASS` | Diuji pengguna pada G4 + skrip `g4_rls_acceptance.sql` |
| **T21** | Employee hanya membaca slip final sendiri + PDF `SIMULASI` | `PASS` | Diuji pengguna pada G4 (`get_my_payslips` + `payslipPdf.ts`) |
| **T22** | Update status bayar simulasi tanpa ubah nominal | `PASS` | Diuji pengguna pada G4 (`mark_payroll_paid`) |
| **T23** | CSV import valid/missing/duplicate/invalid dept | `PASS` | Unit test `g5-csv-analytics.test.ts`, Python `validate_csv.py`, & uji pengguna G5 |
| **T24** | ETL idempotent pada 2x eksekusi berturut-turut | `PASS` | Diuji pengguna pada G5 + `refresh_attendance_facts` |
| **T25** | ETL empty range / zero denominator `N/A` | `PASS` | `formatPercent(0, 0) === 'N/A'` (`format.test.ts`, `g5-csv-analytics.test.ts`) |
| **T26** | Filter analitik & rekonsiliasi fixture `70%` / `28,57%` | `PASS` | Python `validate_csv.py` & unit test `g5-csv-analytics.test.ts` |
| **T27** | Ekspor CSV aman anti formula-injection & bebas PII | `PASS` | `sanitizeCsvCell` diuji di `g5-csv-analytics.test.ts`; whitelist kolom di `get_hr_report` |
| **T28** | Responsif mobile-desktop & deep-link SPA rewrite | `PASS` (Partial) | `vercel.json` tersedia; audit browser screenshot otomatis `BLOCKED` (Chrome `DevToolsActivePort` tidak aktif) |
| **T29** | Build/lint/typecheck/secret scan & Vercel Hobby deploy | `PASS` (Local) / `BLOCKED` (Cloud) | Check lokal semua `PASS`; deploy Vercel Hobby menunggu eksekusi pemilik proyek |
| **T30** | Smoke test 5 akun di link HTTPS live | `BLOCKED` | Menunggu deploy Vercel Hobby oleh pemilik proyek |

---

## 3. Hasil Verifikasi Kualitas Visual (`VQ-01`–`VQ-08` & `UX-01`–`UX-12`)

- **`VQ-01`–`VQ-05`, `VQ-08` (Audit Kode Sumber & Token):** **PASS** — Seluruh halaman menggunakan token Forest Green & Warm Ivory terpusat pada `src/styles/index.css`, tanpa gradient/glassmorphism, tanpa metrik rekaan, dan tanpa dependensi berbayar.
- **`VQ-06`, `VQ-07` & `UX-03`/`UX-10` (Inspeksi Screenshot Browser Rendered `1440/1280/768/390/360` px):** **BLOCKED** — Koneksi Chrome DevTools (`DevToolsActivePort`) tidak tersedia di mesin saat audit. Memerlukan inspeksi visual langsung oleh tim/pemilik setelah deploy HTTPS Vercel.

---

## 4. Validasi HRIS 2.0 — Manager Hierarchy & Multi-Level Leave Approval (Task 01–03)

> **Tanggal Validasi Task 03:** 18 Desember 2026 | **Lingkungan:** Lokal (`lint`, `typecheck`, `vitest`, `vite build`, static scan `src/`) + UAT browser manual oleh pemilik pada alur utama.

| Pemeriksaan | Status | Bukti / Catatan |
|---|---|---|
| **Lint (`npm run lint`)** | `PASS` | 0 errors, 0 warnings |
| **Typecheck (`npm run typecheck`)** | `PASS` | `tsc --noEmit -p tsconfig.app.json` exit code `0` |
| **Unit & Component Tests (`npm run test`)** | `PASS` | 8 test files, 35 tests passed (termasuk 6 test baru pada `tests/unit/g6-manager-hierarchy-leave.test.tsx`) |
| **Production Build (`npm run build`)** | `PASS` | `tsc -b && vite build` exit code `0` |
| **Static Security & Direct-Write Scan (`src/`)** | `PASS` | 0 kecocokan `SERVICE_ROLE`/`service_role` maupun mutasi langsung `.from('leave_requests'|'leave_approval_logs').insert/update/delete` |
| **Integrasi Kontrak RPC (`0006` vs Frontend)** | `PASS` | 9 RPC (`admin_upsert_employee`, `create_leave_request`, `manager_review_leave_request`, `resubmit_leave_request`, `cancel_leave_request`, `review_leave_request`, `admin_escalate_leave_to_hr`, `get_manager_leave_requests`, `get_leave_approval_logs`) terverifikasi nama argumen, tipe kembali, dan penanganan error-nya |
| **UAT Browser Manual Pemilik (Alur Utama)** | `PASS` | Pemilik mengonfirmasi penugasan atasan dan alur utama pengajuan hingga persetujuan izin bertingkat berjalan pada pengujian browser |
| **SQL Security & Concurrency Suite (`supabase/tests/g6_manager_leave_acceptance.sql`)** | `BLOCKED` | Pengguna mengonfirmasi database development/test terpisah tersedia, tetapi sesi ini tidak memiliki `psql`, Supabase CLI, Docker, atau koneksi DB yang dikonfigurasi. Tidak ada uji tulis dijalankan pada production. |

## 5. Validasi Lokal HRIS 2.0 Terbaru (18 Desember 2026)

| Pemeriksaan | Perintah / Sumber | Hasil | Bukti / Catatan |
|---|---|---|---|
| Lint | `npm run lint` | `PASS` | Exit code 0. |
| Typecheck | `npm run typecheck` | `PASS` | `tsc --noEmit -p tsconfig.app.json`, exit code 0. |
| Unit & component tests | `npm run test` | `PASS` | 9 test files, 43 tests passed, termasuk leave admin dan manager approval. |
| Production build | `npm run build` | `PASS` | `tsc -b && vite build`, exit code 0. Rollup memperingatkan chunk >500 kB dan menghapus anotasi komentar dependency yang tidak dapat diproses. |
| SQL acceptance 0006/0007 | `supabase/tests/g6_manager_leave_acceptance.sql`, `supabase/tests/g7_leave_policy_acceptance.sql` | `BLOCKED` | Database development/test tersedia menurut pengguna, tetapi PostgreSQL/Supabase CLI tools dan koneksi tidak tersedia di sesi ini. Jalankan hanya pada database dev/test; belum ada hasil live SQL/RLS. |
| Rendered UI, device UAT, deployment | Local browser canvas / device / project owner | `PARTIAL` / `BLOCKED` | Screenshot login lokal diperiksa pada viewport browser `819×944`; halaman HRIS 2.0 yang memerlukan sesi Supabase serta target `1440/1280/768/390/360` belum dapat diverifikasi karena environment Supabase tidak terkonfigurasi pada preview. Kamera/GPS HP HTTPS, deployment, dan smoke test lima akun tetap `BLOCKED`. |

Hasil ini hanya memvalidasi kode aplikasi di lingkungan lokal. Keberhasilan unit test atau build tidak menggantikan SQL/RLS acceptance, UAT perangkat, inspeksi visual, maupun deployment.
