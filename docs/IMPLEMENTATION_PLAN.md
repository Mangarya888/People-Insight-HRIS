# PeopleInsight — Implementation Plan

> **Versi:** 1.1 | **Tanggal:** 8 Desember 2026 | **Status:** Gate G0 — High-Fidelity UI Prototype (Menunggu Review Visual Manusia)  
> **Sumber Otoritatif:** `AGENTS.md`, `docs/PRD_PeopleInsight.md` (v1.0), `docs/UI_UX.md` (v1.1 — Concept A: Forest Green & Warm Ivory)  
> **Catatan Pengecualian G0:** Atas otorisasi eksplisit pengguna, sub-tahap **G0 High-Fidelity UI Prototype** dijalankan menggunakan Vite + React + TypeScript + Tailwind CSS + Recharts + `@fontsource/inter` secara terisolasi pada `src/prototype/` dengan data contoh sintetis. **Gate G1 (Project Foundation, Supabase Auth/DB/RLS, Migrations) tetap berstatus `NOT STARTED`** dan belum ada resource Supabase atau Vercel yang dibuat.

> **Catatan status (18 Desember 2026):** Bagian di bawah ini adalah rencana historis dari baseline awal dan tidak lagi menggambarkan status repository saat ini. Scope HRIS 2.0 telah disetujui dan dicatat pada PRD v1.1; gunakan `docs/PROGRESS.md`, `docs/TEST_REPORT.md`, dan `docs/DEVELOPMENT_ROADMAP.md` untuk status terbaru. Pernyataan G0/G1 pada snapshot lama bukan bukti status deployment atau migration live.

---

## 1. Status Repositori & Lingkungan Saat Ini

Hasil inspeksi workspace `c:\Users\angga\Downloads\PeopleInsight` pada saat perencanaan:
- **Git status:** Belum diinisialisasi sebagai Git repository (`not a git repository`). Inisialisasi Git (`git init`), `.gitignore`, dan `.env.example` akan dilakukan pada Gate G1 (atau sesuai instruksi pemilik repositori sebelum G1).
- **Berkas yang ada:**
  - `AGENTS.md` — aturan kerja coding agent, batasan non-negotiable, gate order, dan kebijakan Rp0.
  - `docs/PRD_PeopleInsight.md` — spesifikasi fungsional, non-fungsional, database contract, RPC, RLS, dan test plan (`T01`–`T30`).
  - `docs/UI_UX.md` — spesifikasi desain v1.1 (Forest Green & Warm Ivory, token CSS, layout responsive, kontrak `UI-01`–`UI-16`, dan Anti-AI-Slop Design Contract `VQ-01`–`VQ-08`).
  - `PeopleInsight_Prompts/PeopleInsight_Prompts/` — panduan prompt per fase (`00_README.txt` s.d. `10_Visual_Audit_Anti_AI_Slop.txt`).
- **Belum ada:** `package.json`, `package-lock.json`, `src/`, `supabase/`, `scripts/`, `tests/`, `.env.example`, `vercel.json`, `docs/ERD.md`, `docs/TEST_REPORT.md`, maupun `docs/DEPLOYMENT.md`.

---

## 2. Pemetaan Kebutuhan Fungsional, Non-Fungsional & Ketergantungan Modul

### 2.1 Ringkasan Kebutuhan Fungsional (M01–M09) & Layar UI (UI-01–16)

| Modul | ID Kebutuhan | Layar UI Terkait | Gate | Ketergantungan Utama |
|---|---|---|---|---|
| **M01 — Auth & Authorization** | `AUTH-01`–`AUTH-05` | `UI-01` (`/login`), `/403`, `*`, `UI-10`, `UI-16` | G1 | Supabase Auth, `profiles`, helper role & active-status server |
| **M02 — Employee & Dept Management** | `EMP-01`–`EMP-05` | `UI-03` (`/admin/employees`), `UI-09` (tab Import CSV pada G5) | G1 (`EMP-01`–`04`), G5 (`EMP-05`) | M01 (`profiles`, role `admin`), `departments`, `employees` |
| **M03 — Employee Self-Service (ESS)** | `ESS-01`–`ESS-04` | `UI-11` (`/employee/dashboard`), `UI-14` (`/employee/profile`) | G2 | M01, M02 (`employees` linked to `profile_id`) |
| **M04 — Document Management** | `DOC-01`–`DOC-04` | `UI-06` (`/admin/documents`), `UI-14` (tab Dokumen) | G2 | M01, M02, bucket privat `employee-documents`, `employee_documents` |
| **M05 — Smart Attendance** | `ATT-01`–`ATT-08` | `UI-04` (`/admin/attendance`), `UI-10` (`/admin/settings`), `UI-12` (`/employee/attendance`) | G3 (plus `ATT-01` office settings minimal di G1/G3) | M01, M02, `office_locations`, `attendances`, bucket `attendance-photos`, M06 (blokir izin `approved`) |
| **M06 — Leave Management** | `LEAVE-01`–`LEAVE-05` | `UI-05` (`/admin/leaves`), `UI-13` (`/employee/leaves`) | G3 | M01, M02, `leave_requests`, bucket `leave-evidence`, M05 (cek bentrok absensi), M07 (cek periode final) |
| **M07 — Simple Payroll & PDF** | `PAY-01`–`PAY-07` | `UI-07` (`/admin/payroll`), `UI-15` (`/employee/payroll`) | G4 | M01, M02, M05 (`attendances` check-in valid), `salary_components`, `payroll_periods`, `payroll_records`, jsPDF |
| **M08 — People Analytics** | KPI & Dashboard | `UI-02` (`/admin/dashboard`), `UI-08` (`/admin/analytics`) | G5 | M02, M05, M06, M07 (`payroll_records` final), M09 (`attendance_daily_facts`, `etl_runs`) |
| **M09 — Data Engineering & Reports** | `DATA-01`–`DATA-06` | `UI-09` (`/admin/data`), `UI-08` (ekspor/refresh) | G5 | M02 (`import_employee_rows`), M05/M06 (sumber ETL), Python + Pandas lokal (generator/validator offline) |

> **Catatan `EMP-05` (Import CSV):** `EMP-05` didefinisikan pada M02, namun layar UI-nya berada pada `/admin/data` (`UI-09`) dan spesifikasi Pipeline A berada pada M09 (`DATA-01`–`DATA-02`, Gate G5). Oleh karena itu, `EMP-01`–`EMP-04` diselesaikan pada **G1**, sedangkan `EMP-05` diselesaikan bersama Pipeline A pada **G5**.

### 2.2 Grafik Ketergantungan Antar-Gate

```mermaid
flowchart LR
    G0[G0: Planning & UI Spec] --> G1[G1: Foundation, Auth, Master & RLS]
    G1 --> G2[G2: ESS & Document Management]
    G1 --> G3[G3: Smart Attendance & Leave]
    G2 --> G3
    G3 --> G4[G4: Simple Payroll & PDF]
    G3 --> G5[G5: ETL, Analytics & CSV Reports]
    G4 --> G5
    G5 --> G6[G6: QA Hardening, Deploy & Docs]
```

### 2.3 Kebutuhan Non-Fungsional (`NFR-01`–`NFR-10`)

- **`NFR-01` Cost:** Rp0 total infrastruktur (Vercel Hobby, Supabase Free, GitHub Free, Google/self-hosted Inter OFL, tanpa paid API/SMTP/peta/AI).
- **`NFR-02` Performance:** Target operasi normal `< 3s` pada koneksi wajar untuk 5 akun & dataset <= 1000 rows / 366 hari; upload dan cold start diukur terpisah tanpa klaim SLA produksi.
- **`NFR-03` Responsive:** 360px s.d. 1440px tanpa horizontal overflow halaman; tabel internal horizontal scroll; touch target >= 44x44px dan font input mobile >= 16px.
- **`NFR-04` Security:** RLS pada semua 12 tabel, private Storage (3 bucket), validasi server via RPC, nol secret/service_role di bundle/Git, direct API cross-user isolation tests.
- **`NFR-05` Reliability:** Persistensi setelah reload/logout, uniqueness transaksi (server-enforced), retry aman tanpa fake success.
- **`NFR-06` Maintainability:** TypeScript strict (`"strict": true`), struktur per fitur, migration berurutan & reproducible, lint/typecheck/unit/build clean.
- **`NFR-07` Accessibility:** Navigasi keyboard, focus ring & focus trap dialog, kontras >= 4.5:1 (teks normal) / >= 3:1 (besar/komponen), label eksplisit, `aria-live`, alternatif tabel untuk grafik.
- **`NFR-08` Privacy:** Data sintetis & dokumen `SAMPLE` only, izin kamera/lokasi hanya saat aksi absen (tanpa background tracking), URL signed <= 60 detik, masking NIK di list, zero PII di CSV/log.
- **`NFR-09` Compatibility:** Uji Chrome desktop/Android; Safari iOS bila perangkat tersedia (catat status browser yang belum diuji).
- **`NFR-10` Observability:** Kode error stabil (`AUTH_REQUIRED` s.d. `NETWORK_ERROR`), log ringkas bebas PII, audit table `etl_runs`, pemeriksaan penggunaan kuota gratis secara manual.

---

## 3. Strategi Database, Aturan Bisnis & Keamanan

### 3.1 Kontrak 12 Tabel Aplikasi & Relasi

| # | Tabel | Primary Key | Relasi FK (`ON DELETE RESTRICT` untuk histori) | Aturan Integritas Kritis |
|---|---|---|---|---|
| 1 | `profiles` | `id` (UUID, FK `auth.users`) | `auth.users(id)` | `role` (`admin`/`employee`), default `employee`; `role` immutable dari browser. |
| 2 | `departments` | `id` (UUID) | — | `code` UNIQUE; `name` non-empty; `is_active` boolean; nonaktif bukan delete fisik. |
| 3 | `employees` | `id` (UUID) | `profile_id` -> `profiles(id)` (nullable, UNIQUE), `department_id` -> `departments(id)` | `employee_code` UNIQUE; `end_date >= hire_date`; `status` (`active`/`inactive`); `employment_type` (`permanent`/`contract`/`intern`); perpindahan `department_id` ditolak jika sudah punya transaksi historis. |
| 4 | `office_locations` | `id` (UUID) | — | Singleton aktif (`is_active = true`); `latitude` `[-90,90]`, `longitude` `[-180,180]`, `radius_m` `[50,500]`, `work_start < work_end`, `late_grace_minutes` `[0,60]`; zona WITA. |
| 5 | `attendances` | `id` (UUID) | `employee_id`, `office_id`, `department_id` | UNIQUE `(employee_id, work_date)`; `check_out_at >= check_in_at`; `in_photo_path` & `out_photo_path` unik lintas seluruh baris/kolom; simpan snapshot koordinat kantor, jarak/akurasi, jadwal, dan `late_minutes`. |
| 6 | `leave_requests` | `id` (UUID) | `employee_id`, `reviewed_by` -> `profiles(id)` | `leave_type` (`permission`/`sick`/`annual_leave`); state `pending -> approved \| rejected \| cancelled` (terminal immutable); `start_date >= today_wita` saat create; rentang <= 30 hari & mengandung hari kerja; `review_note` wajib saat `rejected`. |
| 7 | `employee_documents` | `id` (UUID) | `employee_id`, `reviewed_by` -> `profiles(id)` | UNIQUE `(employee_id, document_type, version)` & UNIQUE `storage_path`; `document_type` (`ktp_sample`/`cv`/`diploma`/`npwp_sample`); versi baru tidak menimpa lama; versi lama immutable. |
| 8 | `salary_components` | `id` (UUID) | `employee_id` | UNIQUE `(employee_id, effective_from)`; `effective_from` wajib hari ke-1 bulan; integer `bigint` nonnegatif `<= 1_000_000_000`; tolak mutasi jika memengaruhi periode payroll final. |
| 9 | `payroll_periods` | `id` (UUID) | `finalized_by` -> `profiles(id)` | UNIQUE `period_start`; 1 periode/bulan kalender; `status` (`draft`/`finalized`); hanya bulan selesai WITA. |
| 10 | `payroll_records` | `id` (UUID) | `period_id`, `employee_id`, `department_id` | UNIQUE `(period_id, employee_id)`; integer IDR; formula server `meal_total = present_days * meal_rate`, `gross = base_salary + fixed_allowance + meal_total + overtime + bonus`, `net = gross - deduction >= 0`; snapshot lengkap; immutable setelah `finalized` kecuali `payment_status` (`unpaid`/`paid`) & `paid_at`. |
| 11 | `attendance_daily_facts` | `(employee_id, work_date)` | `employee_id`, `department_id` | Admin-only; status eksklusif (`present`/`leave`/`absent`/`pending`), plus flag `is_late`, `late_minutes`, `is_incomplete`, `refreshed_at`; rebuild idempotent dalam transaksi + advisory lock. |
| 12 | `etl_runs` | `id` (UUID) | `started_by` -> `profiles(id)` | Admin-only; `run_type` (`import_employees`/`attendance_facts`); catat waktu, status, counts (`rows_read`, `rows_written`, `rows_rejected`), error ringkas bebas PII; tetap tercatat meski transaksi rebuild fakta di-rollback. |

### 3.2 Arsitektur Keamanan, RLS, RPC & Private Storage

1. **Zero-Trust Client & Privilege Separation:**
   - Frontend hanya memakai `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (anon/publishable key). `service_role` key hanya dipakai di script lokal pemilik proyek dan dilarang keras masuk kode Vite, `.env.example`, Git, atau chat.
   - `REVOKE INSERT, UPDATE, DELETE` pada seluruh tabel bisnis untuk role `anon` dan `authenticated`. Mutasi hanya lewat PostgreSQL RPC terkontrol.
   - `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;` lalu `GRANT EXECUTE` eksplisit ke `authenticated` untuk setiap RPC.
   - Setiap fungsi `SECURITY DEFINER` wajib `SET search_path = ''` dengan referensi skema eksplisit (`public.*`, `auth.uid()`), memeriksa `auth.uid()`, status akun aktif (`employees.status = 'active'` untuk employee), serta role dari tabel `profiles` (via helper `SECURITY DEFINER` anti-recursion seperti `public.is_admin()`).
2. **Row Level Security (RLS) per Role:**
   - **Anon:** `0` akses baca/tulis pada semua 12 tabel bisnis.
   - **Employee (`active`):**
     - `profiles`: `SELECT` milik sendiri.
     - `departments`: `SELECT` daftar departemen aktif / departemen sendiri (minimal ID, kode, nama).
     - `office_locations`: `SELECT` kantor aktif (untuk preview radius sebelum absen).
     - `employees`: `SELECT` baris sendiri saja (`profile_id = auth.uid()`).
     - `attendances`, `leave_requests`, `employee_documents`: `SELECT` baris milik sendiri (`employee_id = current_employee_id()`).
     - `payroll_records`: `SELECT` hanya record milik sendiri yang periodenya berstatus `'finalized'`.
     - `payroll_periods`: `SELECT` hanya periode `'finalized'` di mana employee tersebut memiliki `payroll_records` (atau melalui RPC `get_my_payslips` agar metadata draft tidak bocor).
     - `salary_components`, `attendance_daily_facts`, `etl_runs`: **TIDAK ADA** kebijakan `SELECT` untuk employee (terblokir total).
   - **Employee (`inactive`):** Tidak dapat menjalankan RPC bisnis apa pun (`ACCOUNT_INACTIVE`); UI memeriksa status dan melakukan logout bersih.
   - **Admin:** `SELECT` seluruh 12 tabel, mutasi tetap melalui RPC tervalidasi (server-side role check, lock, snapshot, audit).
3. **Private Storage Policies (3 Buckets):**
   - `attendance-photos`: MIME `image/jpeg`, maks 300 KB, path `{auth.uid()}/{uuid}.jpg`.
   - `employee-documents`: MIME `image/jpeg`, `image/png`, `application/pdf`, maks 1 MB, path `{auth.uid()}/{uuid}.{ext}`.
   - `leave-evidence`: MIME `image/jpeg`, `image/png`, `application/pdf`, maks 1 MB, path `{auth.uid()}/{uuid}.{ext}`.
   - Semua bucket **private** (`public = false`). Akses preview menggunakan `createSignedUrl(..., 60)` (<= 60 detik) hanya oleh pemilik objek atau `admin`.
   - Upload dibatasi ke prefix `{auth.uid()}/...` untuk user dengan profil/employee aktif, tanpa overwrite (`upsert: false`).
   - Delete oleh employee hanya diizinkan pada objek di prefix miliknya yang **belum direferensikan** di tabel transaksi (`attendances`, `employee_documents`, `leave_requests`), untuk membersihkan file orphan bila RPC gagal.

### 3.3 Aturan Bisnis Kritis yang Harus Ditegakkan Server

- **Timezone & Tanggal Lokal:** Seluruh kalkulasi hari kerja, `work_date`, batas bulan selesai payroll, dan rentang tanggal izin/ETL memakai `(now() AT TIME ZONE 'Asia/Makassar')::date` dan waktu `Asia/Makassar`.
- **Geofence & Check-in/out:** Jarak Haversine dengan jari-jari bumi `6371000` m, clamp `[0, 1]`, full precision pada keputusan server (`distance_m <= office.radius_m` dan `accuracy_m <= 50`). Gunakan advisory lock / row lock per employee + `UNIQUE(employee_id, work_date)` agar request paralel hanya menghasilkan 1 row.
- **Keterlambatan (`late_minutes`):** `CEIL(EXTRACT(EPOCH FROM (check_in_wita_time - (scheduled_start + make_interval(mins => grace_minutes)))) / 60.0)` jika positif, selain itu `0`.
- **Concurrency Leave vs Attendance:** Gunakan `pg_advisory_xact_lock` per `employee_id` pada `record_check_in`, `create_leave_request`, dan `review_leave_request` agar approved leave dan check-in pada tanggal sama tidak pernah terjadi bersamaan.
- **Immutability Periode Final:** Setelah `payroll_periods.status = 'finalized'`, tolak `generate_payroll`, `update_payroll_draft`, perubahan `salary_components` dengan `effective_from <= finalized_period_start`, serta `review_leave_request` atau perubahan master `hire_date`/`end_date` yang mengintervensi bulan yang sudah final.
- **Idempotency ETL & CSV Import:**
  - `import_employee_rows`: tolak seluruh kelompok duplikat dalam batch, tolak `employee_code` yang sudah ada (no overwrite), validasi format tanggal & `department_code` di server.
  - `refresh_attendance_facts`: advisory lock global ETL, `DELETE` + `INSERT` (atau upsert + prune) dalam 1 transaksi agar retry identik dan bebas duplikat; kegagalan transaksi me-rollback fakta lama namun tetap mencatat status `failed` di `etl_runs` (via sub-blok / transaksi terpisah yang aman).
- **CSV Export Hardening:** UTF-8, escaping kutip/koma/newline standar RFC 4180, netralisasi formula injection (awalan `=`, `+`, `-`, `@`, `\t`, `\r` diawali `'`), serta whitelist kolom tanpa NIK, alamat, phone, koordinat GPS mentah, storage path, token, atau password.

---

## 4. Identifikasi Konflik, Celah Spesifikasi, Risiko & Blocker

### 4.1 Konflik / Ketidaksinkronan Antar-Dokumen & Resolusi Minimal yang Diusulkan

| # | Temuan / Ketidaksinkronan | Sumber | Resolusi Teknis Minimal (Tanpa Mengubah Aturan PRD) |
|---|---|---|---|
| C1 | **Status Gate G0 (`AGENTS.md` & `UI_UX.md` vs `PeopleInsight_Prompts`)**: `AGENTS.md` menyebut "Planning (G0). Do not implement until the user explicitly requests a development gate", sementara prompt saat ini secara eksplisit meminta *planning only* (membuat `IMPLEMENTATION_PLAN.md` & `PROGRESS.md`). | `AGENTS.md`, `UI_UX.md` §14, User Request | Menghentikan tahap ini murni pada perencanaan (`G0 Planning`), dan merekomendasikan peninjauan rencana sebelum melangkah ke **G0 UI Prototype** atau langsung **G1 Project Foundation** sesuai persetujuan pengguna. |
| C2 | **Format CSS Token (`UI_UX.md` §2.0.1 hex vs Tailwind v3/v4 shadcn)**: `UI_UX.md` menuliskan kontrak CSS dalam Hex (`#F7F6F0`), sementara shadcn/ui standar memakai HSL/OKLCH. | `UI_UX.md` §2.0.1 | Pada G1, sesuaikan definisi `@theme` / CSS variables agar cocok dengan versi Tailwind + shadcn/ui yang terpasang dengan nilai warna identik terhadap tabel token §2 `UI_UX.md`. |
| C3 | **Visibilitas Menu Gate Berikutnya**: `UI_UX.md` §4 mendefinisikan 9 rute admin & 6 rute employee, sedangkan §11 melarang CTA inert / dummy success sebelum gatenya selesai. | `UI_UX.md` §4 & §11 | Pada G1–G4, hanya tampilkan menu untuk modul yang sudah diimplementasikan (atau beri status non-aktif/keterangan "Belum tersedia pada gate ini" tanpa tombol palsu). Semua 15 rute aktif penuh pada G5. |
| C4 | **Akses Employee terhadap Metadata Periode Payroll (`payroll_periods`)**: PRD §6.2 melarang employee membaca `payroll_periods` global, tetapi `UI-15` & `PAY-06` butuh daftar bulan final beserta `period_start`/`period_end`. | `PRD` §6.2, `UI_UX.md` `UI-15` | Sediakan `get_my_payslips()` (RPC `SECURITY DEFINER` own-only) dan/atau policy `SELECT` pada `payroll_periods` yang dibatasi ketat hanya untuk baris `status = 'finalized'` yang memiliki `payroll_records` milik `current_employee_id()`. |
| C5 | **Posisi `EMP-05` (Import CSV Master) antara M02 (G1) dan M09 (G5)**: `EMP-05` tercantum di tabel M02, namun UI-nya di `/admin/data` (`UI-09`) dan logika Pipeline A di M09 (Gate G5). | `PRD` §2.3, §5 M02 & M09, §7 | Implementasikan `EMP-01`–`EMP-04` di **G1**, dan implementasikan `EMP-05` bersama Pipeline A (`DATA-01`–`DATA-02`) di **G5**. |
| C6 | **Status `incomplete` untuk Hari Ini vs Jam Pulang**: Pada hari berjalan sebelum jam pulang kantor lewat, karyawan yang sudah check-in namun belum check-out berstatus `present` dan belum `is_incomplete`; setelah jam pulang lewat barulah `is_incomplete = true`. | `PRD` §5 M08/M09, `UI_UX.md` `UI-04` | Terapkan logika seragam pada view/query `UI-04` (live) dan fungsi ETL `refresh_attendance_facts`: `is_incomplete = (check_out_at IS NULL AND (work_date < today_wita OR now_wita_time > scheduled_end))`. |
| C7 | **Aturan `effective_from` Gaji vs Periode Final**: PRD §5 `PAY-01` memperbolehkan beberapa versi `salary_components`, sedangkan §6 melarang operasi historis yang mengubah periode final. | `PRD` §5 M07, §6 | `admin_set_salary_component` wajib menolak jika terdapat `payroll_periods` berstatus `finalized` dengan `period_start >= p_effective_from` (atau yang sudah memakai komponen tersebut sebagai sumber final). |
| C8 | **Atribut yang Belum Ditetapkan PM (PRD §15)**: Nama perusahaan fiktif, koordinat GPS kantor uji, dan apakah perlu Figma Free eksternal sebelum G1 belum ditetapkan. | `PRD` §15, `UI_UX.md` §16 | Gunakan nama perusahaan fiktif yang jelas berlabel demo/simulasi saat seed G1 (atau konfirmasi dari user), koordinat kantor diisi Admin melalui `/admin/settings` saat setup (bukan hardcode), dan `docs/UI_UX.md` v1.1 menjadi baseline desain yang sah. |

### 4.2 Daftar Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| **Supabase Free Project Paused** (7 hari inaktif) | Demo/UAT gagal mendadak jika DB paused | Cek status dashboard Supabase H-1 sebelum demo; tidak memasang cron ping yang melanggar kebijakan free tier. |
| **Batasan Email SMTP Supabase Free** | Lupa password / konfirmasi email tidak terkirim | Nonaktifkan public signup; pre-provision 5 akun dengan email terkonfirmasi oleh pemilik proyek; ubah password dari dalam sesi login (`AUTH-03`). |
| **Vercel Hobby Collaboration Limit** | Deploy gagal dari akun kolaborator lain | Satu pemilik personal melakukan merge/deploy dari repo personal; anggota lain bekerja lewat PR/branch atau deploy via CLI oleh pemilik. |
| **Akses Kamera / GPS Browser di Non-HTTPS / Izin Ditolak** | Fitur check-in gagal pada browser HTTP atau laptop tanpa GPS akurat | Wajib uji melalui `localhost` (secure context) atau HTTPS Vercel; gunakan HP nyata untuk UAT `ATT-02`–`ATT-04`; tampilkan pesan retry yang spesifik (`ATT-07`). |
| **Leakage Data atau Credential ke Git / Bundle** | Pelanggaran keamanan & aturan proyek | `.gitignore` mengecualikan `.env*` (kecuali `.env.example`); pre-build secret check di CI/G6; tidak ada `service_role` di kode frontend atau SQL seed. |
| **Orphan Files di Private Storage** | Kuota 1 GB terpakai atau referensi foto ganda | Cegah reuse `storage_path` di DB; policy delete terbatas untuk orphan milik sendiri jika RPC gagal; bersihkan file test setelah evaluasi. |
| **Log `etl_runs` Hilang Saat Rollback Fakta** | Kegagalan ETL tidak teraudit (`DATA-06`) | Pisahkan pencatatan kegagalan `etl_runs` atau kembalikan status error terkontrol agar fakta lama tetap utuh (rollback) namun riwayat run `failed` tetap tercatat. |

### 4.3 Evaluasi Kelayakan Zero-Budget (Rp0)

| Komponen | Batas Paket Gratis | Estimasi Pemakaian PeopleInsight | Status |
|---|---|---|---|
| **Vercel Hobby** | Personal non-commercial, HTTPS bawaan, bandwidth & build minutes cukup untuk demo SPA statis | 1 SPA React + Vite (`dist/`), traffic 5 pengguna + penguji | **Layak (Rp0)** |
| **Supabase Free** | 500 MB PostgreSQL, 1 GB Storage, 50.000 MAU | DB target `<= 10 MB`; Storage estimasi `<= 65–100 MB` (foto terkompres 100–150 KB, dokumen `<= 1 MB`, 5 akun) | **Layak (Rp0)** |
| **GitHub Free** | Repo public/private, kolaborator | 1 repo personal pemilik + PR kolaborator | **Layak (Rp0)** |
| **Library & Font** | Open-source (MIT/Apache/OFL) | React, Vite, Tailwind, shadcn/ui, Lucide, Recharts, jsPDF, Zod, Vitest, Playwright, `@fontsource/inter` (OFL), Python/Pandas lokal | **Layak (Rp0)** |

---

## 5. Struktur Direktori Akhir yang Diusulkan

Menyelaraskan `docs/PRD_PeopleInsight.md` §9 dengan modul UI & testing pada `docs/UI_UX.md`:

```text
peopleinsight/
├── AGENTS.md
├── README.md
├── .env.example                      # Hanya placeholder VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.app.json
├── vite.config.ts
├── vercel.json                       # SPA rewrite fallback ke /index.html
├── index.html
├── docs/
│   ├── PRD_PeopleInsight.md
│   ├── UI_UX.md
│   ├── IMPLEMENTATION_PLAN.md        # Dibuat pada G0
│   ├── PROGRESS.md                   # Dibuat & diperbarui tiap gate
│   ├── ERD.md                        # Dibuat pada G1, difinalkan G6
│   ├── TEST_REPORT.md                # Diperbarui tiap gate (hasil PASS/FAIL/BLOCKED + bukti)
│   ├── DEPLOYMENT.md                 # Dibuat pada G6
│   └── review/                       # Screenshot review visual sintetik (bebas PII)
├── src/
│   ├── main.tsx
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx                # Protected routes, role redirect, /403, *
│   │   ├── providers.tsx             # AuthProvider, QueryClient/state, Toaster
│   │   └── layouts/
│   │       ├── AppShell.tsx          # Shell terpadu role-aware
│   │       ├── AdminSidebar.tsx      # Sidebar 248px Forest (#1C3829) & drawer tablet/mobile
│   │       ├── EmployeeBottomNav.tsx # Bottom nav 4 item mobile + safe area
│   │       └── Topbar.tsx            # Topbar 64px, judul konteks, menu profil/logout
│   ├── components/
│   │   ├── ui/                       # Primitives shadcn/ui bertoken semantik
│   │   ├── common/                   # PageHeader, MetricCard, StatusChip, DataTable, FilterBar,
│   │   │                             # ChartCard, EmptyState, ErrorState, ConfirmDialog,
│   │   │                             # FreshnessBanner, SensitivePreview
│   │   └── media/                    # FileUpload, CameraCapture, LocationCheck
│   ├── features/
│   │   ├── auth/                     # LoginPage (UI-01), AuthContext, session & active guard
│   │   ├── employees/                # AdminEmployeesPage (UI-03), DepartmentsTab, services, schemas
│   │   ├── ess/                      # EmployeeDashboard (UI-11), EmployeeProfilePage (UI-14)
│   │   ├── documents/                # AdminDocumentsPage (UI-06), DocumentsTab, signed URL helpers
│   │   ├── attendance/               # EmployeeAttendancePage (UI-12), AdminAttendancePage (UI-04)
│   │   ├── leaves/                   # EmployeeLeavesPage (UI-13), AdminLeavesPage (UI-05)
│   │   ├── payroll/                  # AdminPayrollPage (UI-07), EmployeePayrollPage (UI-15), payslipPdf.ts
│   │   ├── analytics/                # AdminDashboard (UI-02), AdminAnalyticsPage (UI-08), charts
│   │   ├── data-management/          # AdminDataPage (UI-09): CSV Import, ETL Runner, Safe Exports
│   │   └── settings/                 # AdminSettingsPage (UI-10), EmployeeSettingsPage (UI-16)
│   ├── lib/
│   │   ├── supabase.ts               # Client dengan publishable key saja
│   │   ├── format.ts                 # Formatter WITA, IDR integer, persen lokal, masking NIK
│   │   ├── errors.ts                 # Pemetaan 16 error code server -> copy Indonesia
│   │   ├── csv.ts                    # Parser & hardened CSV exporter (anti formula-injection)
│   │   └── image.ts                  # Kompresi JPEG kamera 100–150 KB (max 300 KB)
│   ├── types/
│   │   ├── database.types.ts         # Generated / sinkron dengan skema PostgreSQL
│   │   └── domain.ts                 # Enum, RPC payloads, UI view models
│   └── styles/
│       └── index.css                 # Token CSS Forest Green & Warm Ivory + Inter font
├── supabase/
│   ├── migrations/                   # SQL berurutan (0001_..., 0002_..., dst.)
│   ├── seed.sql                      # Data sintetis bisnis (tanpa password)
│   └── tests/                        # Skrip uji SQL/RLS & acceptance checks
├── scripts/
│   ├── provision_demo_users.mjs      # Script lokal owner (baca env lokal, tanpa secret di repo)
│   ├── generate_demo_data.py         # Generator data historis sintetis & CSV fixture (Pandas)
│   └── validate_csv.py               # Validator offline expected KPI & CSV fixture (Pandas)
└── tests/
    ├── unit/                         # Vitest: formatter, validasi Zod, payroll, CSV, late_minutes
    └── e2e/                          # Playwright: alur multi-role & visual viewport checks
```

---

## 6. Rencana Pengembangan per Gate (G0–G6) & Pemetaan Acceptance Criteria

Prinsip pelaksanaan: setiap gate dieksekusi berurutan, hanya atas persetujuan eksplisit pengguna, dengan verifikasi `lint`, `typecheck`, `unit test`, `build`, uji RLS/SQL, dan visual check (`VQ-01`–`VQ-08`) sebelum berpindah gate.

### Gate G0 — Planning & UI Specification (Saat Ini)
- **Lingkup:** Pemahaman menyeluruh spesifikasi, identifikasi konflik & risiko, arsitektur, rencana gate, dan dokumentasi kemajuan awal.
- **Deliverable:** `docs/IMPLEMENTATION_PLAN.md`, `docs/PROGRESS.md`.
- **Exit Criteria:** Rencana disetujui pengguna/PM; konflik awal tercatat dan disepakati; belum ada implementasi aplikasi. *(Catatan: jika pengguna menginginkan prototipe UI statis terisolasi sebelum G1 sesuai daftar prompt lokal, hal tersebut dapat dijalankan sebagai sub-tahap G0.5 sebelum inisialisasi G1).*

### Gate G1 — Project Foundation, Auth, Master Data & RLS
- **Kebutuhan PRD:** `AUTH-01`–`AUTH-05`, `EMP-01`–`EMP-04` (plus `ATT-01` skema/config awal kantor jika diperlukan settings dasar), `NFR-01`, `NFR-04`, `NFR-06`.
- **Layar UI:** Token CSS (`UI_UX.md` §2), `AppShell`, `UI-01` (`/login`), `/403`, `*`, `UI-03` (`/admin/employees` — tab Karyawan & Departemen), kerangka awal `UI-10` (`/admin/settings` bagian keamanan akun & konfigurasi dasar) / `UI-16` (`/employee/settings` ubah password & logout), serta state jujur untuk rute gate berikutnya.
- **Database & Security:**
  - Migration tabel `profiles`, `departments`, `employees`, `office_locations`.
  - Helper `is_admin()`, `current_employee_id()`, `is_active_employee()`, RLS pada ke-4 tabel, `REVOKE` direct write.
  - RPC: `admin_upsert_department`, `admin_upsert_employee`, `admin_set_employee_status`, `admin_set_office` (dasar).
  - Provisioning guide & script lokal `scripts/provision_demo_users.*` (tanpa hardcoded secret), `.env.example`, `vercel.json`, `docs/ERD.md` awal.
- **Acceptance & Verifikasi:** `T01`–`T05`, `T29` (partial build/lint/typecheck/secret check), `UX-01`, `UX-02`, `UX-04`, `VQ-01`–`VQ-08`.

### Gate G2 — Employee Self-Service (ESS) & Document Management
- **Kebutuhan PRD:** `ESS-01`–`ESS-04`, `DOC-01`–`DOC-04`.
- **Layar UI:** `UI-11` (`/employee/dashboard`), `UI-14` (`/employee/profile` tab Data diri & Dokumen), `UI-06` (`/admin/documents`).
- **Database & Security:**
  - Migration tabel `employee_documents`, bucket privat `employee-documents` (JPG/PNG/PDF <= 1 MB), storage policies (`{auth.uid()}/{uuid}.{ext}`), signed URL <= 60 detik.
  - RPC: `update_my_profile` (whitelist 6 kolom personal + validasi NIK demo 16 digit), `register_document`, `review_document` (alasan wajib saat `rejected`), `get_my_summary` (tahap awal: profil & dokumen).
- **Acceptance & Verifikasi:** `T06`–`T09`, `UX-05`, `UX-12` (masking NIK & isolasi storage lintas user), `VQ-01`–`VQ-08` (termasuk mobile 360/390px).

### Gate G3 — Smart Attendance & Leave Management
- **Kebutuhan PRD:** `ATT-01`–`ATT-08`, `LEAVE-01`–`LEAVE-05`.
- **Layar UI:** `UI-10` (`/admin/settings` lengkap lokasi & jam kerja), `UI-12` (`/employee/attendance`), `UI-04` (`/admin/attendance`), `UI-13` (`/employee/leaves`), `UI-05` (`/admin/leaves`), update `UI-11` (kartu absensi & pengajuan terbaru real dari DB).
- **Database & Security:**
  - Migration tabel `attendances`, `leave_requests`, bucket privat `attendance-photos` (JPEG <= 300 KB) dan `leave-evidence` (<= 1 MB), storage policies (anti-reuse path lintas transaksi, cleanup orphan milik sendiri).
  - RPC: `admin_set_office`, `record_check_in`, `record_check_out` (Haversine server `6371000` m, `accuracy <= 50`, workday Senin–Jumat WITA, snapshot jadwal & kantor, `late_minutes` ceil, advisory lock per employee), `create_leave_request`, `cancel_leave_request`, `review_leave_request` (advisory lock bersama attendance + cek periode payroll final).
  - Client utilities: kompresi JPEG `100–150 KB` (`max 300 KB`), geolocation `enableHighAccuracy: true, maximumAge: 0, timeout: 15000`, `getUserMedia` `facingMode: 'user'` + pembersihan track kamera.
- **Acceptance & Verifikasi:** `T10`–`T17`, `UX-06`, `UX-07`, `VQ-01`–`VQ-08`, termasuk uji perangkat HP HTTPS nyata (dengan izin anggota untuk lokasi/kamera).

### Gate G4 — Simple Payroll & PDF Payslip
- **Kebutuhan PRD:** `PAY-01`–`PAY-07`.
- **Layar UI:** `UI-07` (`/admin/payroll` — tab Komponen gaji & Periode payroll + detail draft/final), `UI-15` (`/employee/payroll` + tombol unduh PDF jsPDF berlabel `SIMULASI`), update `UI-11` (shortcut status slip gaji).
- **Database & Security:**
  - Migration tabel `salary_components`, `payroll_periods`, `payroll_records`, proteksi `PERIOD_FINALIZED` pada RPC historis terkait (G1/G3/G4).
  - RPC: `admin_set_salary_component`, `generate_payroll` (hanya bulan selesai WITA, rekap `present_days` dari `attendances` valid), `update_payroll_draft`, `finalize_payroll` (validasi lengkap, transaksi tunggal, snapshot immutable), `mark_payroll_paid` (simulasi), `get_my_payslips`.
  - Generator PDF client-side via `jsPDF` (teks terstruktur, label/watermark `SIMULASI`, bebas NIK/rekening).
- **Acceptance & Verifikasi:** `T18`–`T22` (termasuk kasus manual `Rp5.400.000` & penolakan net negatif / komponen belum lengkap / akses lintas user), `UX-08`, `VQ-01`–`VQ-08`.

### Gate G5 — Data Engineering, People Analytics & Reports
- **Kebutuhan PRD:** `EMP-05`, `DATA-01`–`DATA-06`, `M08` (KPI, Charts, Freshness, Rule-based insights).
- **Layar UI:** `UI-02` (`/admin/dashboard` terhubung ke query/facts live), `UI-08` (`/admin/analytics` dengan Recharts + alternatif tabel + `FreshnessBanner`), `UI-09` (`/admin/data` tab Import CSV, Pipeline ETL, Laporan).
- **Database, Python & SQL Pipeline:**
  - Migration tabel `attendance_daily_facts`, `etl_runs`, views (`security_invoker = true` atau via RPC admin-only).
  - RPC: `import_employee_rows` (validasi server, anti-duplicate, no overwrite, log ke `etl_runs`), `refresh_attendance_facts` (maks 366 hari s.d. hari ini WITA, `generate_series` Senin–Jumat, advisory lock ETL, rollback fakta bila gagal sambil mencatat run `failed`), `get_hr_analytics`, `get_hr_report`.
  - Scripts lokal: `scripts/generate_demo_data.py` & `scripts/validate_csv.py` (Python 3 + Pandas) untuk menghasilkan 4 karyawan x histori sintetis + CSV fixture + memvalidasi metrik fixture `70%` presence / `28,57%` late rate.
  - Hardened CSV export di `src/lib/csv.ts` (anti formula-injection & bebas PII terlarang).
- **Acceptance & Verifikasi:** `T23`–`T27`, `UX-09`, `VQ-01`–`VQ-08`.

### Gate G6 — Hardening, End-to-End QA, Deployment & Academic Docs
- **Kebutuhan PRD:** `NFR-01`–`NFR-10`, Definition of Done (§10.1), Deliverables (§14).
- **Lingkup:**
  - Audit responsivitas lintas `360`, `390`, `768`, `1280`, `1440` px dan zoom 200%, keyboard accessibility, kontras warna, reduced motion.
  - Uji E2E Playwright (`T01`–`T28` terotomatisasi sebisa mungkin + skrip SQL RLS), secret scan pada `dist/` & Git history.
  - Finalisasi `README.md`, `docs/ERD.md`, `docs/TEST_REPORT.md`, `docs/DEPLOYMENT.md`.
  - Pendampingan deployment Vercel Hobby oleh pemilik proyek & UAT 5 akun nyata di HTTPS (`T29`–`T30`).
- **Acceptance & Verifikasi:** `T28`–`T30`, `UX-01`–`UX-12`, `VQ-01`–`VQ-08`, checklist Definition of Done 100% terverifikasi dengan bukti aktual (PASS/FAIL/BLOCKED).

---

## 7. Konfigurasi Manual Pemilik Proyek (Owner Prerequisites)

Operasi berikut memerlukan akun/otoritas pemilik proyek dan **tidak boleh** dilakukan atau diminta kredensialnya oleh AI agent:
1. **GitHub Repository:** Membuat repo personal pemilik di GitHub (kolaborator diundang via branch/PR).
2. **Supabase Project (Free Plan):**
   - Membuat project baru di tier Free (tanpa add-on berbayar).
   - Mematikan *Enable email confirmations / public sign-ups* pada Authentication Settings sehingga public registration tertutup.
   - Mengatur Site URL & Redirect URLs sesuai `localhost` dan domain Vercel nantinya.
   - Menjalankan migration SQL (via Supabase CLI/SQL Editor sesuai prosedur teruji) dan menyimpan URL + `publishable/anon key` ke `.env.local` lokal.
3. **Provisioning 5 Akun Demo (1 Admin + 4 Employee):**
   - Dibuat manual melalui Supabase Dashboard atau script lokal pemilik (`SUPABASE_SECRET_KEY` hanya di terminal lokal, tidak pernah di-commit/dikirim ke chat).
   - Menautkan akun `admin` (`profiles.role = 'admin'`) dan 4 akun `employee` ke baris `employees`.
4. **Konfigurasi Lokasi Kantor Uji:** Setelah login Admin pada G1/G3, mengisi koordinat latitude/longitude riil lokasi pengujian via `/admin/settings`.
5. **Vercel Hobby Deployment (G6):** Pemilik personal menautkan repo GitHub personal (atau deploy via Vercel CLI), mengisi env `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`, serta memverifikasi HTTPS aktif.
6. **Retensi & Cleanup Pasca-Penilaian:** Menghapus foto absensi, dokumen contoh, dan data uji dalam maksimal 30 hari setelah penilaian selesai.

---

## 8. Strategi Pengujian & Verifikasi Kualitas Visual

### 8.1 Piramida Pengujian Teknis
1. **Unit Tests (Vitest + React Testing Library):**
   - Formatter WITA, IDR integer, persen lokal, masking NIK (`src/lib/format.ts`).
   - Skema Zod & validasi batas input (`ESS-02`, `LEAVE-02`, `PAY-01`, `ATT-01`).
   - Kalkulasi rumus payroll & uji fixture `Rp5.400.000` (`T18`), serta formula neutralization CSV (`T27`).
   - State UI component contracts (loading, empty, error, disabled submit).
2. **Database & RLS Acceptance Tests (`supabase/tests/`):**
   - Pengujian API/SQL langsung untuk `anon`, `employee A`, `employee B`, `inactive employee`, dan `admin` (memverifikasi `T02`–`T04`, `T08`, `T12`–`T16`, `T18`–`T25`).
   - Tidak mengandalkan route guard frontend sebagai bukti keamanan.
3. **Python / Pandas Offline Verification (`scripts/validate_csv.py`):**
   - Memverifikasi fixture CSV import (`valid`, `missing`, `duplicate`, `invalid department`) dan merekonsiliasi KPI fixture `70%` presence / `28,57%` late rate (`T23`, `T26`).
4. **End-to-End & Device UAT (Playwright + HP Nyata):**
   - Playwright untuk alur lintas role, deep-link reload (`T28`), mock geolocation/camera di CI, dan tangkapan layar viewport multi-ukuran.
   - UAT perangkat nyata melalui HTTPS Vercel untuk kamera `getUserMedia` dan `Geolocation API` di dalam/luar radius (`T10`–`T11`, `T30`).

### 8.2 Verifikasi Kualitas Visual & Anti-AI-Slop (`VQ-01`–`VQ-08`, `UX-01`–`UX-12`)
Setiap gate yang mengubah UI wajib:
1. Memeriksa screenshot aktual pada lebar **1440px, 1280px (desktop)**, **768px (tablet)**, dan **390px, 360px (mobile)** bila browser tool tersedia (jika tidak tersedia, dicatat **BLOCKED** dengan alasan, bukan dianggap lulus).
2. Mengaudit kepatuhan token Forest Green & Warm Ivory (`#1C3829`, `#426B4D`, `#A3B881`, `#E5EDDA`, `#F7F6F0`, `#FFFFFF`, `#E0E3D8`, `#59675D`), tidak ada gradient/glassmorphism/welcome hero besar/card bersarang/metric palsu/CTA inert.
3. Memverifikasi skenario data panjang (nama panjang, nominal IDR jutaan), empty state jujur, error inline, zoom 200%, dan navigasi keyboard.
4. Mencatat seluruh hasil aktual (PASS / FAIL / BLOCKED + bukti screenshot bebas PII) ke `docs/TEST_REPORT.md` dan `docs/PROGRESS.md`.
