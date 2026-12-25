# PeopleInsight HRIS 2.0 (`v2.0-rc2`) — Outline Deliverable Kuliah (PPT, Laporan & Demo)

> **Catatan Kejujuran Data:** Seluruh metrik mengacu langsung pada bukti pengujian aktual di `docs/TEST_REPORT.md`, `docs/G15_D_FINAL_RELEASE_CANDIDATE_REPORT.md`, dan hasil verifikasi HTTPS langsung pada `docs/G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` (`https://peopleinsight.vercel.app`). Pisahkan selalu antara kesiapan infrastruktur live (skema 36 migrasi `HEALTHY`) dan status pengisian data seed operasional demo.

---

## 1. Kerangka Slide Presentasi (11 Slide — Sinkron `v2.0-rc2`)

1. **Slide 1 — Judul:** *PeopleInsight HRIS 2.0: Enterprise Multi-Company HRIS & People Analytics* (`"Manage People. Understand Data."`), rilis `v2.0-rc2`, proyek demonstrasi nonkomersial dengan anggaran infrastruktur Rp0.
2. **Slide 2 — Latar Belakang & Masalah:** Fragmentasi data karyawan & kontrak lintas entitas, absensi/koreksi manual rawan selisih, persetujuan bertingkat tanpa jejak audit/SLA, kerumitan perhitungan gaji & pajak/BPJS, serta ketiadaan pipeline analitik SDM yang terintegrasi.
3. **Slide 3 — Solusi End-to-End (HRIS 2.0):** Core HR & Kontrak Efektif (`EXP-1..3`), Smart GPS Attendance & Shift Berversi (`EXP-4`), Enterprise Approval & Delegasi Berbatas Waktu, Multi-Country Payroll & Pajak (`PPh 21 TER` / `BPJS` vs `SG Statutory Sim`, Off-Cycle THR/Final Settlement, Revisi Terkontrol SoD, Slip PDF v2), Batch ETL & Analytics, Transactional Outbox & Audit Reliabilitas, serta Supabase Realtime Live Sync.
4. **Slide 4 — Ruang Lingkup Multi-Entitas & Netralitas Data:** Grup sintetis `GRP-E2E` dengan dua entitas terisolasi: **`PI-HQ`** (`Asia/Makassar`, `IDR`) dan **`PI-SG`** (`Asia/Singapore`, `SGD`), akun demo sintetis (`PI-001` s.d. `PI-004` / persona `P0–P9`), dokumen berlabel `SAMPLE`, serta payroll & bank batch berlabel `SIMULATION_ONLY` (non-filing, tanpa transfer bank riil).
5. **Slide 5 — Arsitektur Teknis & Optimasi Frontend (Rp0):** React 19 + Vite 7 + TypeScript ketat -> Route-level `React.lazy` code-splitting (**entry chunk ~272 kB raw / ~84 kB gzip**, `< 500 kB`, 0 warning) -> Vercel Hobby HTTPS -> Supabase Auth, PostgreSQL, RLS, `SECURITY DEFINER` RPC, Private Storage, dan Supabase Realtime (`postgres_changes` terfilter RLS).
6. **Slide 6 — Desain Database, Keamanan & Reliabilitas (`0001–0036`):**
   - **36 migrasi berurutan** (`0001` s.d. `0036`), **78/78 tabel `public` ber-RLS aktif (`100%`)**.
   - **203/203 fungsi `SECURITY DEFINER`** terkunci `SET search_path = ''` (`100%`), `0` `service_role` di frontend.
   - **4 bucket Storage privat (`0` public)** dengan Signed URL berumur pendek + **4 tabel publikasi `supabase_realtime`** (`attendances`, `attendance_correction_requests`, `leave_requests`, `notifications`).
   - Penegakan **Segregation of Duties (SoD)** di level PostgreSQL, proteksi **SSRF** webhook, dan penyimpanan API Key sintetis hanya berupa **hash SHA-256 (`0` plaintext)**.
7. **Slide 7 — Sistem Desain Prussian & Celadon + Beginner-Friendly UX:**
   - Palet resmi **Prussian & Celadon** (`Sidebar #13222E`, `Primary #2F6660`, `Accent #98C4BA`, `Canvas #F4F7F6`, `Ink #14242E`, `Border #DCE4E2`, font `Inter` + `.tabular-nums`, `overflow-x: clip`, ikon Lucide SVG murni).
   - UX ramah pemula: **5 grup navigasi berbahasa lugas** (otomatis menyesuaikan hak akses RBAC), **Panduan Mulai Cepat HR 4 langkah**, **Aksi Cepat 1-klik** mobile karyawan, **4-Step Payroll Workflow Bar**, **Human Error Mapper** (`friendlyErrors.ts`), dan **Unlinked Account Guards** bebas error HTTP 400/406.
8. **Slide 8 — Pipeline Data Engineering & Multi-Domain Analytics:** Import CSV tervalidasi, pipeline ETL idempoten (`incremental` & `full refresh`) ke `attendance_daily_facts` dengan audit `etl_runs`, Group Dashboard (`Individu Unik Aktif` vs `Total Kontrak Aktif`), serta ekspor CSV/XLSX/PDF bebas injeksi formula.
9. **Slide 9 — Hasil Pengujian Aktual (`v2.0-rc2`):**
   - **Static & Dependency Gate:** `lint`, `typecheck`, `build` EXIT 0; `npm audit --omit=dev` = **`0` vulnerabilities**.
   - **Mocked Unit Tests (Vitest):** **`30/30` file, `142/142` unit tests PASS (`100%`)**.
   - **Live Local DB, Concurrency & UAT:** `8/8` regresi SQL lintas milestone (`B.1–B.6`), `18` skenario concurrency 2-sesi `pg_locks` (0 duplikat / 0 deadlock), `8/8` perjalanan bisnis `UAT-01..UAT-08`, serta Live Two-Tab Realtime E2E (`sync ~1,72 dtk`, `crossCompanyLeak = 0`).
   - **Live HTTPS Smoke Test (`https://peopleinsight.vercel.app`):** SPA Deep-Link HTTP `200 OK`, Realtime badge `Live` (`SUBSCRIBED`), Audit Reliabilitas live **`HEALTHY`** (`78/78` RLS `100%`, `203/203` SECDEF `100%`, `4` bucket privat, `0` dead-letter), dan blokir RBAC `/403` `3/3` pada mobile `390×844` (catatan jujur: DB remote menunggu eksekusi seed data operasional demo).
10. **Slide 10 — Analisis Biaya (Rp0) & Batasan Etis/Keamanan:** Operasi penuh pada tier gratis Vercel Hobby + Supabase Free; GPS & selfie browser berfungsi sebagai bukti kehadiran operasional (bukan verifikasi biometrik/anti-spoofing perangkat keras); perhitungan PPh 21 TER, BPJS, CPF, dan Bank Batch CSV murni simulasi edukatif non-filing.
11. **Slide 11 — Kesimpulan & Pengembangan Lanjutan:** Keberhasilan transformasi MVP menjadi HRIS 2.0 multi-perusahaan yang aman, responsif, real-time, dan ramah pengguna awam.

---

## 2. Urutan Demo Presentasi yang Disarankan

1. **Navigasi & Onboarding Ramah Pemula (`/admin/dashboard`):** Tunjukkan tema **Prussian & Celadon**, indikator Realtime **`Live`**, **5 grup sidebar**, **Company Switcher** (`PI-HQ` `Asia/Makassar` IDR ↔ `PI-SG` `Asia/Singapore` SGD), dan kartu **Panduan Mulai Cepat HR**.
2. **Audit Reliabilitas Sistem (`/admin/integrations`):** Klik **Jalankan Audit Reliabilitas** untuk membuktikan langsung di hadapan penguji bahwa `78/78` tabel RLS (`100%`), `203/203` `SECURITY DEFINER` (`100%`), dan `4` bucket privat berstatus **`HEALTHY`**, lalu tunjukkan Outbox/DLQ & Synthetic API Key (`0` plaintext).
3. **ESS Mobile & Aksi Cepat (`/employee/dashboard` & `/employee/profile`):** Pada tampilan mobile `390×844`, tunjukkan **Aksi Cepat 1-klik**, kelengkapan biodata, unggah dokumen `SAMPLE` privat, serta proteksi otomatis `/403` ketika karyawan mencoba mengakses URL admin.
4. **Absensi GPS, Shift & Live Realtime Sync (`/employee/attendance` -> `/admin/dashboard`):** Tunjukkan validasi radius GPS server-side (beserta pesan ramah `OUTSIDE_RADIUS`) dan pembaruan otomatis angka kehadiran di tab Admin tanpa menekan tombol refresh.
5. **Approval Berjenjang & Delegasi (`/admin/approval-workflows` & `/employee/approvals`):** Tunjukkan konfigurasi langkah persetujuan, SLA, delegasi sementara, dan pemblokiran self-approval.
6. **Payroll 4-Langkah, PPh 21 TER & Revisi SoD (`/admin/payroll` -> `/employee/payroll`):** Ikuti **4-Step Workflow Bar** (Komponen & Pajak → Generate Draft → Hitung Prorata & PPh 21 TER/BPJS → Finalisasi), tunjukkan penolakan ramah `SOD_VIOLATION` saat pembuat revisi mencoba menyetujui revisinya sendiri, unduh Bank Batch CSV `SIMULATION_ONLY`, dan pratinjau **Payslip PDF v2**.
7. **ETL & Multi-Domain Analytics (`/admin/data` & `/admin/analytics`):** Jalankan refresh ETL idempoten, baca grafik Recharts Prussian & Celadon, Group Dashboard, dan ekspor laporan aman.

---

## 3. Kerangka Laporan Akhir Kuliah

- **Bab 1 Pendahuluan:** Latar belakang masalah SDM multi-entitas, rumusan masalah, tujuan, ruang lingkup `GRP-E2E` (`PI-HQ` & `PI-SG`), dan kebijakan Rp0.
- **Bab 2 Landasan Teori:** Arsitektur Multi-Tenant RLS PostgreSQL, RBAC & Segregation of Duties (SoD), Transactional Outbox Pattern, Batch ETL & Fact Table, serta prinsip Beginner-Friendly Enterprise UX.
- **Bab 3 Perancangan Sistem:** Arsitektur aplikasi code-split (`React.lazy`), ERD 78 tabel (`docs/ERD.md`), matriks RBAC & Approval Engine, serta spesifikasi desain **Prussian & Celadon** (`docs/UI_UX.md`).
- **Bab 4 Implementasi:** Evolusi migrasi `0001–0036`, fungsi RPC `SECURITY DEFINER`, mesin statutory multi-negara (`ID` & `SG`), modul Realtime `useCompanyRealtimeSync`, dan pemetaan error ramah pengguna (`friendlyErrors.ts`).
- **Bab 5 Pengujian & Evaluasi:** Rekap pengujian berlapis (`Static`, `142/142 Unit`, `SQL Acceptance`, `Authenticated JWT`, `pg_locks Concurrency`, `Browser E2E & Visual QA 4 Viewport`, dan `Live HTTPS Smoke Test`).
- **Bab 6 Analisis Biaya, Keterbatasan & Penutup:** Evaluasi kuota gratis Rp0, batasan simulasi pajak/GPS browser, kesimpulan, dan rekomendasi provisioning data produksi.
