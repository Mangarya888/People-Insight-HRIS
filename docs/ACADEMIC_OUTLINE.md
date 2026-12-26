# PeopleInsight HRIS 2.0 (`v2.1.0`) — Outline Deliverable Kuliah (PPT, Laporan & Demo)

> **Catatan Kejujuran Data:** Seluruh metrik mengacu langsung pada bukti pengujian aktual di `docs/TEST_REPORT.md`, `docs/G15_D_FINAL_RELEASE_CANDIDATE_REPORT.md`, dan hasil verifikasi HTTPS langsung pada `docs/G15_D_LIVE_HTTPS_SMOKE_TEST_REPORT.md` (`https://peopleinsight.vercel.app`). Pisahkan selalu antara kesiapan engineering/infrastruktur (`36` migrasi `HEALTHY`, `20/20` item Master Audit 5 lapis tuntas) dan status pengisian data seed operasional demo pada DB remote.

---

## 1. Kerangka Slide Presentasi (11 Slide — Sinkron `v2.1.0`)

1. **Slide 1 — Judul:** *PeopleInsight HRIS 2.0: Enterprise Multi-Company HRIS & People Analytics* (`"Manage People. Understand Data."`), rilis **`v2.1.0`**, proyek demonstrasi nonkomersial dengan anggaran infrastruktur Rp0.
2. **Slide 2 — Latar Belakang & Masalah:** Fragmentasi data karyawan & kontrak lintas entitas, absensi/koreksi manual rawan selisih, persetujuan bertingkat tanpa jejak audit/SLA, kerumitan perhitungan gaji & pajak/BPJS, serta ketiadaan pipeline analitik SDM yang terintegrasi.
3. **Slide 3 — Solusi End-to-End (HRIS 2.0):** Core HR & Kontrak Efektif (`EXP-1..3`), Smart GPS Attendance & Shift Berversi (`EXP-4`), Enterprise Approval & Delegasi Berbatas Waktu, Multi-Country Payroll & Pajak (`PPh 21 TER` / `BPJS` vs `SG Statutory Sim`, Off-Cycle THR/Final Settlement, Revisi Terkontrol SoD, Slip PDF v2 beremblem vektor), Batch ETL & Executive Analytics, Transactional Outbox & Audit Reliabilitas, serta Supabase Realtime Live Sync.
4. **Slide 4 — Ruang Lingkup Multi-Entitas & Netralitas Data:** Grup sintetis `GRP-E2E` dengan dua entitas terisolasi: **`PI-HQ`** (`Asia/Makassar`, `IDR`) dan **`PI-SG`** (`Asia/Singapore`, `SGD`), akun demo sintetis (`PI-001` s.d. `PI-004` / persona `P0–P9`), dokumen berlabel `SAMPLE`, serta payroll & bank batch berlabel `SIMULATION_ONLY` (non-filing, tanpa transfer bank riil).
5. **Slide 5 — Arsitektur Teknis, Modularisasi & Optimasi Frontend (Rp0):** React 19 + Vite 7 + TypeScript ketat -> Route-level `React.lazy` code-splitting (**entry chunk ~273 kB raw / ~85 kB gzip**, `< 500 kB`, 0 warning) -> **4 halaman admin raksasa dimodularisasi `< 500` baris** (`AdminPayrollPage`, `AdminDataPage`, `AdminEmployeesPage`, `DelegatedApprovalsPage`) -> Vercel Hobby HTTPS dengan **HTTP Security Headers + CSP (`vercel.json`)** -> Supabase Auth, PostgreSQL, RLS, `SECURITY DEFINER` RPC, Private Storage, dan Supabase Realtime (`postgres_changes` terfilter RLS).
6. **Slide 6 — Desain Database, Keamanan & Reliabilitas (`0001–0036`):**
   - **36 migrasi berurutan** (`0001` s.d. `0036`), **78/78 tabel `public` ber-RLS aktif (`100%`)**, filter eksplisit `employee_id` di seluruh query ESS self-service.
   - **203/203 fungsi `SECURITY DEFINER`** terkunci `SET search_path = ''` (`100%`), `0` `service_role` di frontend, `0` `formatTimeWita` hardcoded (100% zona waktu dinamis perusahaan).
   - **4 bucket Storage privat (`0` public)** dengan Signed URL berumur pendek + **4 tabel publikasi `supabase_realtime`** (`attendances`, `attendance_correction_requests`, `leave_requests`, `notifications`).
   - Penegakan **Segregation of Duties (SoD)** di level PostgreSQL, proteksi **SSRF** webhook, proteksi salah timpa gaji, dan penyimpanan API Key sintetis hanya berupa **hash SHA-256 (`0` plaintext)**.
7. **Slide 7 — Sistem Desain Prussian & Celadon, Brand Identity, A11Y & Mobile 390px:**
   - **Logo SVG Resmi (`BrandLogo`)** geometris (motif people-node + rising insight prism) terpasang konsisten pada Login, Sidebar, Mobile Header, Favicon `index.html`, dan header **Payslip PDF v2**.
   - Palet resmi **Prussian & Celadon** (`Sidebar #13222E`, `Primary #2F6660`, `Accent #98C4BA`, `Canvas #F4F7F6`, `Ink #14242E`, `Muted #4E6470` lolos **WCAG 2.1 AA >= 4,5:1**, `0` hardcoded hex di `src/features/**/*.tsx`, font `Inter` + `.tabular-nums`, `overflow-x: clip`, ikon Lucide SVG murni).
   - **Aksesibilitas & Micro-Animations:** 15 modal dimigrasi ke primitif `<Modal>` (Escape, focus trap, focus restore), skip-to-content link, serta micro-animations CSS murni (`pi-fade-in`, `pi-modal-in`, `pi-shimmer`, hover elevation, button press) yang 100% mematuhi `@media (prefers-reduced-motion: reduce)`.
   - **Mobile ESS `390px` & Beginner-Friendly UX:** touch target minimum **`44px`**, bottom nav `12px`, stacked cards bebas overflow horizontal, sidebar ramping dengan grup `Sistem & Pengaturan` collapsible, Panduan Mulai Cepat HR, Aksi Cepat 1-klik, 4-Step Payroll Bar, dan `friendlyErrors.ts`.
8. **Slide 8 — Pipeline Data Engineering & Executive BI Analytics:** Import CSV tervalidasi kalender, pipeline ETL idempoten (`incremental` & `full refresh`) ke `attendance_daily_facts` dengan audit `etl_runs`, **Executive SCR flow** (5 KPI inti + yardstick SLA & delta mingguan + insight berbasis aturan di atas grafik), **Group BI ternormalisasi** (Presence % / Late %, `LineChart` tren grup, Rasio Lembur & Turnover Grup, preset tahun dinamis), serta `<ExportDropdown>` CSV/XLSX/PDF bebas injeksi formula.
9. **Slide 9 — Hasil Pengujian Aktual (`v2.1.0` — 20/20 Master Audit Tuntas):**
   - **Static & Dependency Gate:** `lint` (0 warnings), `typecheck`, `build` EXIT 0; `npm audit --omit=dev` = **`0` vulnerabilities**; entry chunk `< 500 kB`.
   - **Mocked Unit Tests (Vitest):** **`47/47` file, `182/182` unit tests PASS (`100%`)** mencakup seluruh regresi G1–G15, Sprint 1–3B (`20/20` item Master Audit 5 lapis), dan Tahap 4 (BrandLogo + Reduced-Motion).
   - **Live Local DB, Concurrency & UAT:** `8/8` regresi SQL lintas milestone (`B.1–B.6`), `18` skenario concurrency 2-sesi `pg_locks` (0 duplikat / 0 deadlock), `8/8` perjalanan bisnis `UAT-01..UAT-08`, serta Live Two-Tab Realtime E2E (`sync ~1,72 dtk`, `crossCompanyLeak = 0`).
   - **Live HTTPS Smoke Test (`https://peopleinsight.vercel.app`):** SPA Deep-Link HTTP `200 OK`, Realtime badge `Live` (`SUBSCRIBED`), Audit Reliabilitas live **`HEALTHY`** (`78/78` RLS `100%`, `203/203` SECDEF `100%`, `4` bucket privat, `0` dead-letter), dan blokir RBAC `/403` `3/3` pada mobile `390×844`.
10. **Slide 10 — Analisis Biaya (Rp0) & Batasan Etis/Keamanan:** Operasi penuh pada tier gratis Vercel Hobby + Supabase Free; GPS & selfie browser berfungsi sebagai bukti kehadiran operasional (bukan verifikasi biometrik/anti-spoofing perangkat keras); perhitungan PPh 21 TER, BPJS, CPF, dan Bank Batch CSV murni simulasi edukatif non-filing.
11. **Slide 11 — Kesimpulan & Pengembangan Lanjutan:** Keberhasilan transformasi MVP menjadi HRIS 2.0 `v2.1.0` multi-perusahaan yang aman, modular, aksesibel (WCAG 2.1 AA), responsif di mobile `390px`, real-time, dan siap untuk evaluasi/demo.

---

## 2. Urutan Demo Presentasi yang Disarankan

1. **Identitas Brand, Navigasi Ramping & Onboarding (`/login` -> `/admin/dashboard`):** Tunjukkan **BrandLogo SVG** Prussian & Celadon, transisi halus `pi-fade-in`, indikator Realtime **`Live`**, **sidebar 5 grup** dengan `Sistem & Pengaturan` collapsible, **Company Switcher** (`PI-HQ` `Asia/Makassar` IDR ↔ `PI-SG` `Asia/Singapore` SGD), dan kartu **Panduan Mulai Cepat HR**.
2. **Audit Reliabilitas Sistem (`/admin/integrations`):** Klik **Jalankan Audit Reliabilitas** untuk membuktikan langsung bahwa `78/78` tabel RLS (`100%`), `203/203` `SECURITY DEFINER` (`100%`), dan `4` bucket privat berstatus **`HEALTHY`**, lalu tunjukkan Outbox/DLQ & Synthetic API Key (`0` plaintext).
3. **ESS Mobile `390px` & Aksi Cepat (`/employee/dashboard` & `/employee/attendance`):** Pada tampilan mobile `390×844`, tunjukkan touch target `44px`, **Aksi Cepat 1-klik**, stacked cards riwayat absensi & jadwal tanpa horizontal overflow, serta blokir `/403` untuk rute admin.
4. **Absensi GPS, Shift & Live Realtime Sync (`/employee/attendance` -> `/admin/dashboard`):** Tunjukkan validasi radius GPS server-side (beserta pesan ramah `OUTSIDE_RADIUS`) dan pembaruan otomatis angka kehadiran di tab Admin tanpa menekan tombol refresh.
5. **Approval Berjenjang & Delegasi (`/admin/approval-workflows` & `/employee/approvals`):** Tunjukkan konfigurasi langkah persetujuan, SLA, delegasi sementara, dan pemblokiran self-approval.
6. **Payroll 4-Langkah, PPh 21 TER & Revisi SoD (`/admin/payroll` -> `/employee/payroll`):** Ikuti **4-Step Workflow Bar** (Komponen & Pajak dengan proteksi salah timpa gaji & pemisah ribuan → Generate Draft → Hitung Prorata & PPh 21 TER/BPJS → Finalisasi), tunjukkan penolakan ramah `SOD_VIOLATION`, unduh Bank Batch CSV `SIMULATION_ONLY`, dan pratinjau **Payslip PDF v2** beremblem vektor PeopleInsight.
7. **ETL, Executive SCR Analytics & Group BI (`/admin/data`, `/admin/analytics`, `/admin/group-dashboard`):** Jalankan refresh ETL idempoten, tunjukkan alur SCR (5 KPI inti + yardstick SLA + ringkasan berbasis aturan di atas grafik), tab terpadu `Analitik Tenaga Kerja`, Group BI ternormalisasi (`LineChart`, Rasio Lembur & Turnover Grup), serta `<ExportDropdown>` CSV/XLSX/PDF aman.

---

## 3. Kerangka Laporan Akhir Kuliah

- **Bab 1 Pendahuluan:** Latar belakang masalah SDM multi-entitas, rumusan masalah, tujuan, ruang lingkup `GRP-E2E` (`PI-HQ` & `PI-SG`), dan kebijakan Rp0.
- **Bab 2 Landasan Teori:** Arsitektur Multi-Tenant RLS PostgreSQL, RBAC & Segregation of Duties (SoD), Transactional Outbox Pattern, Batch ETL & Fact Table, WCAG 2.1 AA Accessibility, serta prinsip Enterprise UX & Executive BI (SCR).
- **Bab 3 Perancangan Sistem:** Arsitektur aplikasi modular (`< 500` baris/halaman orkestrator) + code-splitting (`React.lazy`), ERD 78 tabel (`docs/ERD.md`), matriks RBAC & Approval Engine, serta spesifikasi desain **Prussian & Celadon v2.1.0** (`docs/UI_UX.md`).
- **Bab 4 Implementasi:** Evolusi migrasi `0001–0036`, fungsi RPC `SECURITY DEFINER`, mesin statutory multi-negara (`ID` & `SG`), modul Realtime `useCompanyRealtimeSync`, keamanan HTTP/CSP (`vercel.json`), BrandLogo SVG, micro-animations `prefers-reduced-motion`, dan pemetaan error ramah pengguna (`friendlyErrors.ts`).
- **Bab 5 Pengujian & Evaluasi:** Rekap pengujian berlapis (`Static`, **`182/182` Unit Tests**, `20/20` item Master Audit 5 lapis, `SQL Acceptance`, `Authenticated JWT`, `pg_locks Concurrency`, `Browser E2E & Visual QA 4 Viewport`, dan `Live HTTPS Smoke Test`).
- **Bab 6 Analisis Biaya, Keterbatasan & Penutup:** Evaluasi kuota gratis Rp0, batasan simulasi pajak/GPS browser, kesimpulan, dan rekomendasi provisioning data produksi.
