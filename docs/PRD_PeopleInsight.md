# PeopleInsight — Product Requirements Document (PRD)

> **Integrated HRIS & People Analytics**  
> Tagline: Manage People. Understand Data.  
> Versi dokumen: 1.0 | 8 Desember 2026 | Status: baseline rancangan, belum diimplementasikan  
> Pemilik produk: kelompok mahasiswa (5 anggota) | Penggunaan: akademik, nonkomersial

Dokumen ini adalah sumber acuan utama untuk developer dan AI coding agent (Codex atau lainnya). Kata **WAJIB** berarti acceptance blocker; **OPSIONAL** berarti tidak menghalangi kelulusan MVP. Jangan menganggap fitur telah selesai sebelum acceptance test dijalankan dan hasilnya dicatat. Perubahan ruang lingkup harus diperbarui dalam PRD terlebih dahulu.

## 1. Ringkasan eksekutif

PeopleInsight adalah aplikasi HRIS berbasis web untuk satu perusahaan fiktif. HR mengelola karyawan, lokasi kantor, absensi, pengajuan izin, dokumen, payroll sederhana, dan dashboard analitik. Karyawan melakukan onboarding, absensi mandiri melalui kamera serta lokasi browser, mengajukan izin, dan melihat slip gaji sendiri. Data operasional diolah menggunakan pipeline batch SQL sehingga dapat menghasilkan informasi manajerial dan laporan. Produk berfungsi sungguhan dengan autentikasi, database dan storage cloud, bukan mockup statis.

### 1.1 Masalah, solusi dan nilai

| Masalah yang diangkat (hipotesis studi kasus) | Solusi | Indikator keberhasilan demo |
|---|---|---|
| Data karyawan dan dokumen tersebar | Master data, profil mandiri, penyimpanan terpusat | Satu profil dapat diperbarui dan dibaca kembali |
| Absensi manual sulit direkap | Selfie, GPS, waktu server, riwayat absensi | Validasi dalam/luar radius dan catatan tersimpan |
| Izin diajukan melalui chat terpisah | Permohonan dan persetujuan digital | Status berubah dan terlihat oleh karyawan |
| Perhitungan gaji manual rawan inkonsistensi | Payroll sederhana, snapshot dan slip gaji | Hasil cocok dengan perhitungan manual |
| Data HR belum siap dianalisis | Validasi CSV, ETL, fakta harian dan dashboard | KPI cocok dengan dataset uji |

Masalah di atas adalah hipotesis perancangan, bukan hasil survei perusahaan nyata. Kelompok dapat mewawancarai atau melakukan usability testing internal dan mencatat hasil aktual tanpa mengarang temuan.

### 1.2 Analisis 5W+1H

| Unsur | Jawaban |
|---|---|
| What | HRIS web terintegrasi dengan Employee Self-Service (ESS), Smart Attendance, Leave, Documents, Simple Payroll dan People Analytics. |
| Why | Menyederhanakan administrasi SDM, mengurangi pekerjaan rekap manual, dan mendukung analisis berbasis data. |
| Who | HR/Admin dan karyawan perusahaan kecil; pengujian dilakukan lima anggota kelompok. |
| Where | Browser laptop/HP; lokasi kantor ditentukan HR, satu perusahaan fiktif. |
| When | Onboarding, hari kerja, pengajuan izin, penutupan payroll bulanan, dan evaluasi data. |
| How | React mengakses Supabase Auth, PostgreSQL, Storage dan fungsi database; kamera/GPS browser menghasilkan data absensi; SQL batch mengolah data menjadi dashboard dan CSV. |

## 2. Tujuan, ruang lingkup dan batasan

### 2.1 Tujuan produk

- Menunjukkan alur end-to-end yang dapat diuji dari profil karyawan sampai pelaporan HR.
- Menghasilkan data transaksi relasional dan pipeline ETL nyata untuk portofolio Data Engineering dan Data Analytics.
- Menyediakan aplikasi online dan seluruh deliverable akademik dengan biaya infrastruktur Rp0.
- Memastikan isolasi data antarkaryawan, khususnya dokumen, foto dan gaji.

### 2.2 Ruang lingkup tetap

- Satu perusahaan fiktif; satu kantor; dua role (`admin`, `employee`); lima akun (1 admin, 4 employee); tidak ada tenant lain.
- Empat karyawan pengujian ditautkan ke akun masing-masing; admin merupakan operator HR, bukan subjek payroll/absensi pada MVP. Data historis sintetis dapat dibuat untuk keempat karyawan, tanpa akun tambahan. Tidak perlu membuat akun untuk data historis.
- Web desktop dan mobile, Bahasa Indonesia; IDR tanpa desimal; Asia/Makassar (WITA, UTC+08:00).
- Hari kerja Senin–Jumat; jam default 08.00–17.00 WITA; tanpa shift/kalender libur nasional. Jam kerja dan radius dapat diubah admin untuk absensi berikutnya. Jadwal kerja tidak boleh berlaku surut.
- Geolokasi dan foto hanya saat karyawan melakukan check-in/out secara sadar; tanpa pelacakan latar belakang.
- Data gaji, NIK dan dokumen semuanya sintetis. Selfie aktual anggota hanya jika mereka menyetujui pengujian; jika tidak, gunakan pengujian kamera dengan objek nonidentitas yang ditandai sebagai demo. Jangan mengunggah KTP/KK/NPWP asli.
- Tidak ada transaksi uang nyata; payroll hanya simulasi.

### 2.3 Prioritas modul dan gate pengembangan

| ID | Modul | Prioritas | Gate |
|---|---|---|---|
| M01 | Authentication & Authorization | Wajib | G1 |
| M02 | Employee & Department Management | Wajib | G1 |
| M03 | Employee Self-Service | Wajib | G2 |
| M04 | Document Management | Wajib | G2 |
| M05 | Smart Attendance | Wajib | G3 |
| M06 | Leave Management | Wajib | G3 |
| M07 | Simple Payroll & PDF Payslip | Wajib | G4 |
| M08 | People Analytics | Wajib | G5 |
| M09 | Data Engineering & Reports | Wajib | G5 |

Tidak termasuk: rekrutmen, performance scoring, payroll bank/PPh 21/BPJS/THR/pesangon, OCR, face recognition/liveness, anti-fake GPS, notifikasi email/WhatsApp, native app, offline attendance, multi-company, multi-office, peta eksternal, approval bertingkat, cuti dengan kuota otomatis, dan AI berbayar. Fitur kosmetik opsional tidak boleh menghambat gate wajib.

## 3. Persona, role, user journey

**Admin (HR):** mengelola data master, menentukan kantor, memeriksa absensi dan dokumen, menyetujui izin, memproses payroll, menjalankan ETL dan membaca laporan agregat. **Employee:** memperbarui profil sendiri, mengunggah dokumen sendiri, check-in/out, mengajukan izin, dan membaca data/gaji sendiri. Keduanya login dengan email + password. Hak akses tidak ditentukan dari query string, localStorage atau role yang dikirim client.

### 3.1 Matriks akses

R = baca; W = operasi tulis yang diizinkan melalui RPC/form sesuai aturan. Tidak ada akses lintas karyawan bagi employee.

| Resource | Admin | Employee |
|---|---|---|
| Akun/role | R; provisioning di dashboard Supabase oleh pemilik proyek | R akun sendiri; ubah password sendiri |
| Data master/departemen | R/W | R master sendiri dan nama departemen |
| Biodata pribadi | R/W sesuai kebutuhan | R/W kolom pribadi sendiri |
| Lokasi kantor aktif | R/W | R |
| Absensi | R semua; tidak mengedit bukti asli | R sendiri; W check-in/out melalui RPC |
| Izin | R semua; approve/reject | R sendiri; create/cancel pending |
| Dokumen | R semua; verifikasi | R sendiri; unggah versi baru |
| Komponen gaji | R/W | Tidak akses tabel komponen langsung |
| Payroll | R/W draft, finalisasi, publikasi | R payroll sendiri yang sudah final/published |
| ETL/analytics/report | R/W admin-only | R riwayat/ringkasan pribadi dari data sendiri |

### 3.2 Skenario utama

1. Pemilik proyek menyediakan 5 akun, HR menghubungkan 4 employee ke data master; pengguna login dan mengganti password bila diperlukan.
2. Karyawan mengisi profil dan mengunggah dokumen contoh. HR memeriksa dan memverifikasi atau menolak.
3. HR mengatur lokasi uji dan radius. Karyawan membuka absensi, memberi izin GPS/kamera, memotret, lalu mengirim check-in; check-out pada hari yang sama.
4. Karyawan mengajukan izin tanggal lain. HR menyetujui atau menolak; status muncul pada riwayat karyawan.
5. HR memproses payroll bulan lalu dari data historis, memeriksa draft, memfinalisasi, dan karyawan mengunduh PDF.
6. HR menjalankan ETL, memilih rentang analitik, membandingkan KPI dan mengekspor CSV.

## 4. Arsitektur teknis dan biaya

### 4.1 Stack yang ditetapkan

| Lapisan | Teknologi |
|---|---|
| UI | React + Vite + TypeScript strict; Tailwind CSS; shadcn/ui; Lucide icons |
| Routing/data | React Router; @supabase/supabase-js; TanStack Query opsional bila dibutuhkan |
| Forms/validation | React Hook Form + Zod; validasi server PostgreSQL tetap wajib |
| Charts | Recharts |
| Backend | Supabase Auth, PostgreSQL, SQL RPC, RLS, private Storage |
| ETL | SQL batch on-demand via RPC; Python 3 + Pandas lokal untuk data sintetis/validasi CSV/QA, bukan server online |
| PDF | jsPDF, dari record payroll yang telah final |
| Test | Vitest; React Testing Library bila diperlukan; Playwright untuk alur E2E; SQL acceptance scripts |
| Hosting | Vercel Hobby; GitHub personal repo; domain bawaan + HTTPS |

Gunakan versi library stabil yang saling kompatibel, periksa dokumentasi resmi saat scaffolding, simpan lockfile dan catat versi. Tidak perlu server Node/Express, Django, VM, Docker cloud, scheduler berbayar, layanan peta, atau API AI. Supabase menjadi backend; RPC untuk business logic sensitif. Browser menggunakan publishable/anon key, bukan secret/service_role key.

```mermaid
flowchart TD
    HR[Browser HR] --> WEB[React SPA di Vercel HTTPS]
    EMP[Browser Employee] --> WEB
    WEB -->|Session JWT| AUTH[Supabase Auth]
    WEB -->|RLS + RPC| DB[(PostgreSQL)]
    WEB -->|Upload privat| ST[Supabase Storage]
    EMP -.-> CAM[Camera dan Geolocation API]
    DB --> RAW[Data transaksi]
    RAW --> ETL[SQL batch: extract, validate, transform, load]
    ETL --> FACT[Attendance daily facts]
    FACT --> DASH[Analytics dan CSV]
    DB --> PAY[Payroll snapshot]
    PAY --> PDF[PDF di browser]
    PY[Python Pandas lokal] -->|CSV sintetis / validasi| RAW
```

### 4.2 Budget dan kuota

| Komponen | Paket | Anggaran |
|---|---|---:|
| Hosting HTTPS + domain bawaan | Vercel Hobby, nonkomersial | Rp0 |
| PostgreSQL/Auth | Supabase Free; database 500 MB | Rp0 |
| Foto/dokumen | Supabase Free; storage 1 GB | Rp0 |
| Source control / library / editor | GitHub Free / open-source / VS Code | Rp0 |
| Desain | Figma Free atau wireframe lokal | Rp0 |
| Total infrastruktur | Tidak mengaktifkan upgrade | Rp0 |

Target internal database <= 10 MB, storage <= 100 MB. Contoh konservatif: 5 akun x 2 foto x 30 hari x 150 KB = 45 MB, ditambah 5 x 4 dokumen x 1 MB = 20 MB, total sekitar 65 MB. Admin sebenarnya tidak absen sehingga kebutuhan lebih rendah. Kuota transfer/request dan batas paket tetap harus dipantau. Paket gratis dapat berubah; biaya AI coding agent di luar infrastruktur, gunakan akses/kuota gratis yang sudah tersedia, jangan mengaktifkan API berbayar. Internet/perangkat yang sudah dimiliki tidak dihitung sebagai biaya tambahan.

Satu anggota menjadi pemilik deployment Vercel dan melakukan merge/deploy dari akun GitHub personalnya; jangan mengandalkan deployment dari GitHub organization atau commit kolaborator yang tidak didukung Hobby. Kolaborator dapat bekerja melalui branch/PR di GitHub. Jika integrasi Git terkendala, pemilik dapat deploy dengan Vercel CLI dari checkout teruji tanpa membeli plan. Supabase Free dapat dijeda setelah sekitar satu minggu tidak aktif; cek status sehari sebelum presentasi. Jangan mengatur cron/ping untuk menghindari kebijakan provider.

## 5. Functional requirements dan acceptance criteria

### M01 — Authentication & Authorization

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| AUTH-01 | Login email/password | Akun valid masuk ke dashboard role; salah password menampilkan pesan generik; tidak membocorkan keberadaan email. |
| AUTH-02 | Provisioning 5 akun | Pemilik proyek membuat 1 admin + 4 employee menggunakan Supabase Dashboard atau script admin lokal; email dikonfirmasi untuk demo dan password sementara unik disampaikan privat. Public signup dimatikan. |
| AUTH-03 | Session, logout, password | Refresh halaman mempertahankan sesi valid, logout membersihkan cache/sesi, pengguna dapat mengganti password sendiri setelah login. Reset akun demo dilakukan pemilik proyek melalui Dashboard; email reset mandiri tidak wajib. |
| AUTH-04 | Role & guards | Employee tidak dapat membuka route admin maupun membaca resource admin lewat REST/RPC langsung; role diambil dari profil server dan immutable bagi employee. |
| AUTH-05 | Deactivation | Employee nonaktif tidak dapat melakukan operasi bisnis, termasuk ketika JWT lama masih valid; UI menampilkan pesan akun tidak aktif dan logout. |

**Keputusan registrasi:** lima anggota mendapatkan akun yang dipersiapkan admin teknis, kemudian login/aktivasi profil di website. Tidak ada form sign-up publik untuk MVP. Default SMTP Supabase dibatasi untuk email anggota project team; tidak bergantung pada email konfirmasi, magic link atau SMTP berbayar. Jika dosen mewajibkan self-registration, buat change request untuk undangan terbatas dengan validasi server; jangan membuka public sign-up sebagai jalan pintas. Jangan simpan password dalam Git, PRD, seed SQL, screenshot, atau log. Admin pertama hanya dibuat melalui operasi terpercaya pemilik project.

### M02 — Employee & Department Management

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| EMP-01 | Master karyawan | Admin dapat create/edit master, menghubungkan akun yang telah diprovision, melihat ID/nama/departemen/jabatan/tanggal bergabung/jenis/status. Kode unik; tanggal mulai valid. |
| EMP-02 | Cari/filter | Cari nama/kode; filter departemen dan status; tampilkan empty state. |
| EMP-03 | Departemen | Admin dapat tambah/edit/nonaktifkan departemen; departemen yang digunakan tidak dihapus fisik. |
| EMP-04 | Nonaktifkan | Nonaktifkan efektif saat ini; isi tanggal lokal hari aktif terakhir dan jangan menghapus absensi, payroll atau dokumen historis. Tidak dapat membuat transaksi baru. |
| EMP-05 | Import master | Admin preview CSV; validasi kode, departemen, tanggal, enum, duplikasi; hanya baris valid di-commit setelah konfirmasi. |

Kolom HR-only: employee_code, profile_id, department_id, position, hire_date, end_date, employment_type, status. Kolom personal editable employee: full_name, phone, address, birth_date, emergency_contact, nik_demo. Email login dikelola Auth; perubahan email tidak masuk scope. Untuk menghindari sejarah analitik salah, perpindahan departemen hanya diizinkan sebelum ada transaksi untuk karyawan atau melalui pengembangan berikutnya; fakta harian dan payroll menyimpan snapshot departemen. Nonaktif berlaku segera saat admin mengonfirmasi; `end_date` adalah hari aktif terakhir (tanggal lokal hari ini pada MVP). Status inactive memblokir transaksi saat itu juga. Penjadwalan nonaktif masa depan dan reaktivasi di luar scope. Jangan backdate perubahan master setelah payroll final. Data transaksi tidak boleh hard-delete dari UI.

### M03 — Employee Self-Service (ESS)

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| ESS-01 | Lihat dan edit profil | Employee hanya dapat melihat/mengubah kolom pribadi sendiri; HR-only fields read-only. Data tersimpan setelah reload. |
| ESS-02 | Validasi data | Nama 2–100 karakter, phone format wajar, tanggal lahir tidak di masa depan, NIK demo hanya 16 digit sintetis atau kosong. Pesan kesalahan per field. |
| ESS-03 | Ringkasan pribadi | Dashboard menampilkan status absensi hari ini, izin terbaru, kelengkapan profil dan akses payroll jika ada. |
| ESS-04 | Profile completeness | Hitung persentase dari enam item: nama, phone, alamat, tanggal lahir, kontak darurat, NIK demo; item terisi dan valid = 1. Dokumen dihitung terpisah (verified/required). |

Tampilkan notice bahwa semua biodata adalah simulasi. Hindari data sensitif yang tidak diperlukan (rekening, KK, biometrik). NIK demo dimasking saat ditampilkan di daftar dan tidak masuk export analytics.

### M04 — Document Management

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| DOC-01 | Upload dokumen | Employee upload KTP SAMPLE, CV, ijazah, atau NPWP SAMPLE, JPG/PNG/PDF, maksimum 1 MB/file. File invalid ditolak dengan pesan. |
| DOC-02 | Riwayat dan status | Dokumen baru `pending`; employee melihat jenis/status/versi dan dapat mengakses file sendiri. Re-upload membuat versi baru, tidak menimpa bukti lama. |
| DOC-03 | Verifikasi HR | Admin dapat membaca file privat dan memilih `verified` atau `rejected`; alasan wajib jika ditolak; reviewer dan timestamp dicatat. |
| DOC-04 | Isolasi | Employee A tidak dapat memperoleh file atau signed URL employee B, bahkan melalui path langsung. |

Private bucket `employee-documents`. Path `{auth_user_id}/{document_uuid}.{ext}`. Atur MIME dan ukuran bucket, validasi ukuran/tipe/ekstensi client, file tidak dipercaya; tanpa malware scanner/OCR, jangan klaim verifikasi identitas sebenarnya. URL sementara maksimal 60 detik. Dokumen terbaru ditentukan oleh versi per tipe; status versi lama immutable. KTP dan NPWP contoh wajib memiliki label SAMPLE. Pada demo hanya KTP dan CV dianggap jenis wajib untuk ringkasan dokumen; ijazah dan NPWP opsional.

### M05 — Smart Attendance

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| ATT-01 | Office settings | Admin set nama kantor, latitude [-90,90], longitude [-180,180], radius 50–500 m (default 100), jam masuk/pulang, toleransi terlambat 0–60 menit (default 0). Wajib konfigurasi koordinat riil tempat tes oleh admin, tidak di-hardcode. |
| ATT-02 | Location & camera | Employee meminta lokasi saat aksi, melihat jarak/akurasi dan status radius, membuka kamera depan, mengambil/retake foto, lalu konfirmasi. Tidak meminta izin otomatis saat membuka dashboard. |
| ATT-03 | Check-in | RPC memvalidasi auth, status aktif, hari kerja, foto privat milik user, koordinat finite dan dalam batas, akurasi <= 50 m, jarak <= radius, tidak ada izin approved dan belum check-in. Catat waktu server. |
| ATT-04 | Check-out | Hanya sesudah check-in pada tanggal lokal sama, validasi foto dan lokasi ulang, satu kali saja. Jangan membuat catatan pulang tanpa masuk. |
| ATT-05 | Keterlambatan | Hitung dari waktu server terhadap jam masuk + toleransi, bulatkan ke atas setiap pecahan menit positif setelah batas toleransi (ceil); jika tidak melewati batas, hasil nol. Simpan nilai `late_minutes` dengan snapshot jam kerja. |
| ATT-06 | Riwayat | Employee melihat tanggal, jam masuk/pulang, status, keterlambatan milik sendiri. Admin melihat semua, filter tanggal/departemen, preview foto privat. |
| ATT-07 | Error/retry | Permission denied, kamera tidak tersedia, timeout, lokasi tidak akurat, luar radius, duplicate, jaringan gagal, hari libur, izin approved: tampilkan pesan spesifik, jangan mencatat absensi gagal. |
| ATT-08 | Concurrency | Dua request check-in bersamaan menghasilkan hanya satu baris; checkout kedua ditolak. UI disable saat submit, tetapi database menjadi enforcement utama. |

**Flow:** klik masuk/pulang → ambil lokasi dengan `enableHighAccuracy:true, maximumAge:0, timeout:15000` → lokasi valid? → kamera `getUserMedia` dengan preferensi `facingMode:user` → preview/retake → konfirmasi dan kompres JPEG target 100–150 KB, hard max 300 KB → upload privat → panggil RPC → sukses berdasarkan respons server. Ambil ulang lokasi jika capture berlangsung lebih dari 60 detik (client-side freshness, bukan bukti keamanan). Hentikan semua camera tracks saat keluar/submit. Tidak menggunakan file picker sebagai jalur absensi normal. Browser membutuhkan HTTPS dan permission eksplisit; gunakan perangkat nyata saat UAT.

Backend menghitung jarak Haversine dengan radius bumi 6.371.000 m, clamp intermediate value [0,1]; gunakan full precision saat validasi, rounding hanya untuk tampilan. RPC tidak menerima timestamp absensi atau jarak hasil perhitungan client sebagai kebenaran. Simpan lat/lng/accuracy/derived distance dan snapshot kantor saat check-in/out. Lokasi dan accuracy dari browser tetap dapat dimanipulasi; foto bukan biometrik. Tidak ada anti-spoofing atau klaim bukti kehadiran absolut. Tidak ada peta berbayar.

Private bucket `attendance-photos`, path `{auth_user_id}/{uuid}.jpg`; foto masuk/pulang berbeda. RPC memastikan object ada, prefix pemilik benar, tipe/ukuran sesuai metadata bucket, belum dipakai pada transaksi lain. Storage + DB bukan transaksi atomik: jika RPC gagal, hapus foto yang belum direferensikan melalui policy/cleanup yang aman; admin melakukan orphan cleanup berkala bila perlu. Foto yang sudah direferensikan tidak boleh ditimpa/dihapus employee. Jangan merekam lokasi secara berkala atau mencatat lokasi di log.

Tanggal lokal server = `(now() AT TIME ZONE 'Asia/Makassar')::date`; timestamp tersimpan timestamptz. Check-in/out hanya Senin–Jumat, tidak dibatasi rentang jam (di luar jam kerja ditandai jika telat); checkout hari berikutnya tidak diizinkan, status `incomplete`. Tidak ada koreksi manual pada MVP; admin dapat melaporkan exception di luar aplikasi. Untuk demo akhir pekan, gunakan rekaman uji/seed historis, bukan memalsukan timestamp server. Hari kerja tetap Senin–Jumat; hari libur nasional tidak dihitung khusus.

### M06 — Leave Management

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| LEAVE-01 | Buat permohonan | Employee mengisi jenis `permission`, `sick`, `annual_leave`, tanggal mulai/selesai, alasan 5–500 karakter, bukti opsional <= 1 MB; default pending. |
| LEAVE-02 | Validasi rentang | Mulai >= tanggal server hari ini; akhir >= mulai; maksimum 30 hari kalender dan mengandung hari kerja. Tolak rentang bentrok pending/approved milik sendiri atau absensi yang sudah ada pada hari kerja dalam rentang. |
| LEAVE-03 | Approval | Admin approve/reject hanya status pending; alasan penolakan wajib; reviewer dan waktu server. Approval ulang mengecek overlap, absensi yang telah tercatat, dan periode payroll final. |
| LEAVE-04 | Cancel | Employee dapat cancel permohonan sendiri yang masih pending; tidak dapat cancel approved atau mengubah status secara langsung. |
| LEAVE-05 | Riwayat | Employee melihat status/alasan keputusan sendiri; HR filter status, jenis dan tanggal. |

State machine: `pending -> approved | rejected | cancelled` dengan tahap persetujuan HRIS 2.0 (`approval_stage`: `manager | hr | returned | completed`). Jika karyawan memiliki `manager_id` aktif saat pengajuan, permohonan masuk ke tahap `manager` (atasan dapat `approved` -> `hr`, `returned` untuk revisi/resubmit, atau `rejected`); jika tidak memiliki manajer, permohonan langsung ke tahap `hr`. Status terminal (`approved`, `rejected`, `cancelled`) tidak dapat diubah; jatah cuti otomatis tetap di luar scope. Approved leave memblokir check-in pada tanggal yang tercakup. Pending (termasuk `returned`) tidak memblokir check-in; approval selanjutnya harus gagal jika sudah ada absensi. Hari Sabtu/Minggu dalam rentang tidak dihitung sebagai hari izin pada analytics. Gunakan lock transaksi per employee (`att_leave:{employee_id}`) dan lock periode payroll untuk menyelaraskan approval, attendance, dan payroll final. Bucket `leave-evidence` privat dengan policy dan path yang sama; manajer yang ditugaskan dapat mengakses lampiran bukti pengajuan bawahannya saja. Tidak meminta data medis asli.

### M07 — Simple Payroll

Payroll adalah simulasi akademik, bukan sistem penggajian sesuai regulasi. Tidak ada potongan otomatis karena izin, sakit, keterlambatan, atau alpa. Tidak ada transfer uang. Admin menetapkan gaji pokok, tunjangan tetap transport/jabatan (gabung `fixed_allowance`), tunjangan makan per hari hadir, bonus, lembur nominal dan potongan nominal simulasi.

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| PAY-01 | Salary setup | Admin menetapkan komponen nonnegatif, effective_from tanggal pertama bulan, unique per employee+effective_from; pilih versi terakhir yang berlaku pada awal periode. |
| PAY-02 | Payroll period | Satu periode per bulan kalender, status draft/finalized. Generate hanya untuk bulan yang sudah selesai dalam WITA; gunakan bulan historis sintetis untuk demo. |
| PAY-03 | Generate draft | Satu record per employee yang aktif sepanjang/sebagian periode dan punya komponen gaji; MVP tidak melakukan prorata, HR meninjau hasil. Rekap hari hadir dari transaksi check-in valid pada periode, bukan angka client. Jika komponen belum ada, tampilkan error dan blokir finalisasi sampai lengkap. |
| PAY-04 | Review & adjust | HR edit bonus, lembur, potongan draft nonnegatif; regenerate hanya jika dikonfirmasi dan jelaskan efek perubahan. Simpan input manual, hitung ulang nilai turunan server. Net tidak boleh negatif. |
| PAY-05 | Finalize | HR mengonfirmasi seluruh periode; backend revalidasi komponen, rekap dan formula dalam satu transaksi; freeze nilai dan snapshot. Record final tidak dapat diregenerate/diedit/dihapus; employee baru dapat melihat setelah final. |
| PAY-06 | Payslip PDF | Employee hanya membaca payroll final miliknya, mengunduh PDF yang berisi nama/kode/periode/departemen, semua komponen dan gaji bersih; watermark SIMULASI; tidak memuat NIK atau rekening. |
| PAY-07 | Payment status | Admin dapat menandai final sebagai `paid` secara simulasi; status tidak mengubah nominal. Employee melihat status. Tidak ada transaksi bank. |

Rumus server (semua integer Rupiah, gunakan bigint atau numeric(14,0), batas input wajar <= Rp1 miliar/komponen, hindari float):

```
meal_total = present_days * meal_rate
gross = base_salary + fixed_allowance + meal_total + overtime + bonus
net = gross - deduction
```

`present_days` = count tanggal hari kerja dengan check-in valid, termasuk telat/incomplete; approved leave, weekend dan absent tidak dihitung. Gaji pokok dan tunjangan tetap tidak diprorata pada MVP. Periode final mengunci hasil, perubahan komponen baru tidak mengubah slip lama. Contoh: pokok 4.000.000 + tetap 300.000 + 20 x 25.000 + lembur 250.000 + bonus 500.000 - potongan 150.000 = **Rp5.400.000**. Finalisasi hanya jika semua karyawan eligible yang dimaksud memiliki record, tidak ada nominal invalid, dan jumlah record sama dengan daftar eligible. Record gaji snapshot: kode/nama/departemen, periode, rate, hari hadir, gross/net dan seluruh input. Jangan bergantung pada master data terbaru untuk slip historis.

> **Pembaruan HRIS 2.0 (G15-B.1 / Migrasi `0027`):** Mendukung mata uang integer per perusahaan aktif (`IDR`/`SGD`, dipisahkan pada Group Dashboard tanpa penjumlahan lintas mata uang), alur persetujuan opsional melalui Enterprise Approval Engine (`module_type = 'payroll'` dengan auto-finalisasi atomik saat disetujui Finance Approver), trigger immutability tingkat tabel (`trg_payroll_periods_immutable_final`, `trg_payroll_records_immutable_final`), serta pratinjau PDF in-app (`jsPDF`) di samping unduh PDF. Seluruh batasan akademik tetap mengikat (tanpa PPh 21/TER, BPJS, prorata, potongan absensi/izin otomatis, maupun transfer bank nyata).

### M08 — People Analytics

Dashboard HR menampilkan filter date range dan departemen (opsional semua); default bulan berjalan sampai hari ini. Freshness harus mempertimbangkan perubahan employee/attendance/leave/department/office sejak refresh, pergantian tanggal lokal, serta perubahan status pending ketika jam pulang lewat; gunakan updated_at server dan coverage rentang sukses, atau tandai stale secara konservatif jika tidak dapat membuktikan data lengkap. Payroll final menggunakan data live snapshot, bukan facts. Payroll chart hanya periode final dan filter bulan, terpisah dari tanggal absensi. Data berasal dari database, bukan angka hardcode. Tampilkan timestamp ETL terakhir, badge stale jika transaksi berubah setelah refresh, dan CTA refresh admin. Employee hanya melihat ringkasan sendiri dari query RLS, tidak mengakses dashboard agregat HR.

| KPI | Definisi | Sumber |
|---|---|---|
| Active headcount | Karyawan dengan hire_date <= tanggal acuan dan end_date null atau >= tanggal acuan (status aktif untuk hari ini) | employees |
| Expected workdays | Satu employee-day pada hari Senin–Jumat dalam masa kerja dan rentang sampai hari ini; termasuk izin approved | attendance_daily_facts |
| Presence rate | employee-day dengan check-in valid / expected workdays x 100% | facts |
| Late rate | employee-day dengan late_minutes > 0 / employee-day hadir x 100% | facts |
| Absent rate | employee-day status absent / expected workdays x 100%; hari ini yang belum selesai = pending, bukan absent | facts |
| Leave days | employee-day dengan approved leave menurut jenis, hanya hari kerja | facts |
| Incomplete | Check-in tanpa check-out setelah jam pulang/hari berakhir | facts |
| Payroll cost | SUM gross semua payroll final pada periode (biaya gross simulasi, bukan seluruh biaya perusahaan) | payroll_records |
| Net payroll | SUM net final | payroll_records |

Jika denominator nol tampilkan N/A, bukan 0% palsu. Filter status chart menggunakan kategori eksklusif (`present`, `leave`, `absent`, `pending`); present mencakup late/incomplete sebagai flag terpisah. Grafik: headcount per departemen (bar), tren presence mingguan/bulanan (line), distribusi status (donut), late per departemen (bar), gross payroll bulanan (line/bar). Tabel rekap dan CSV sesuai filter. UI dapat menampilkan insight sederhana berbasis aturan: departemen dengan late rate terbesar (beri konteks denominator), bulan tertinggi payroll, atau perubahan presence. Tidak ada AI/prediksi atau penilaian kinerja individu.

### M09 — Data Engineering & Reports

Tujuan: mendemonstrasikan pipeline nyata, bukan sekadar menampilkan grafik dari data dummy di frontend.

**Pipeline A — import CSV master:** extract dari file, normalisasi trim, case enum, tanggal ISO YYYY-MM-DD, cek header dan missing values, kode unik, cek department. Preview jumlah valid/rejected; reject data ambigu, jangan mengisi nilai secara sembarang. Commit baris valid dengan konfirmasi admin melalui RPC, validasi ulang server; idempotent: kode existing ditolak (tidak overwrite), duplicate dalam batch ditolak untuk seluruh kelompok duplicate. Maksimum 1000 baris / 1 MB, data sintetis. CSV columns `employee_code,full_name,department_code,position,hire_date,employment_type`; akun login tidak dibuat dari CSV. Rekam hitungan import tanpa NIK, password atau isi file raw. Jangan mengubah role dari CSV. Script Pandas lokal dapat membuat/validasi file sample dan expected metrics; website tidak bergantung pada server Python.

**Pipeline B — attendance facts (batch ETL):**

1. Extract employee master, department, attendance, approved leave untuk rentang tanggal, maksimum 366 hari per run, sampai hari ini WITA.
2. Transform dengan kalender generate_series Senin–Jumat, masa kerja, left join transaksi/izin, flag hadir/late/incomplete, snapshot departemen dan status prioritas hadir > approved leave > pending jika hari ini belum jam pulang > absent. Untuk hari tanpa record, gunakan jam pulang kantor saat ini; karena tidak ada history jadwal lengkap, aturan ini hanya relevan hari ini (jadwal historis dianggap tetap).
3. Load ke `attendance_daily_facts` dengan PK employee_id+work_date. Dalam satu transaksi, rebuild rentang secara idempotent (delete/reinsert atau upsert + hapus obsolete rows), jangan menghasilkan duplicate. Gunakan satu advisory lock ETL agar run tidak bentrok. HR memilih rentang dan klik `Refresh analytics`; filter dashboard harus menampilkan pesan jika rentang belum diproses atau stale, tidak menyajikan data kosong sebagai data lengkap.
4. Log `etl_runs`: tipe, start/end, status, date range, rows read/written/rejected dan error ringkas. Jika transaksi rebuild gagal, rollback data fakta lama; log gagal ditulis di transaksi terpisah atau exception handler yang mempertahankan rollback fakta. Jangan mencatat data pribadi mentah.
5. SQL views / RPC agregasi untuk dashboard, payroll dari snapshot final. Data sumber tetap menjadi sumber kebenaran; refresh ketika data transaksi berubah, bukan jadwal berbayar. Payroll memakai transaksi langsung sehingga tidak dipengaruhi stale facts.

| ID | Kebutuhan | Acceptance criteria |
|---|---|---|
| DATA-01 | Import preview | CSV fixture dengan valid, missing, duplicate dan departemen invalid diklasifikasikan benar; hasil reject dapat diekspor tanpa data sensitif. |
| DATA-02 | Commit | Baris valid masuk database setelah konfirmasi; retry tidak menggandakan data. |
| DATA-03 | ETL | Jalankan rentang 1 bulan; fakta sesuai kalender/masa kerja/izin/absensi, hasil disimpan; run kedua sama menghasilkan jumlah dan nilai yang sama. |
| DATA-04 | Dashboard | KPI dan grafik berubah setelah transaksi dan refresh; filter konsisten, empty dan zero denominator ditangani. |
| DATA-05 | Reporting | Admin dapat download CSV data master terbatas, attendance summary, leave summary, payroll final. Export mengikuti filter, tidak memuat NIK, alamat, phone, GPS mentah, file path, token atau password. |
| DATA-06 | Auditability | Riwayat ETL menampilkan waktu, status, row counts, rentang, pesan error generik; employee tidak bisa menjalankan atau membaca log admin. |

CSV export UTF-8, header jelas, tanggal ISO dan nilai uang integer. Escape kutip/koma/newline; netralkan formula spreadsheet pada string yang berawalan `=`, `+`, `-`, `@`, tab atau carriage return. Grafik dan laporan harus dapat direkonsiliasi dengan SQL query uji. Tidak ada data warehouse terpisah.

## 6. Data model dan database contract

Baseline 12 tabel aplikasi (10 tabel operasional + 2 tabel ETL). Supabase `auth.users` dan `storage.objects` merupakan tabel platform, bukan tabel aplikasi. Gunakan migration SQL berurutan, UUID PK default `gen_random_uuid()` kecuali PK komposit; FK dengan `restrict` untuk data historis; `created_at`/`updated_at` timestamptz default server sesuai kebutuhan. Enum dapat dibuat sebagai PostgreSQL enum atau CHECK yang konsisten. Nama di bawah merupakan kontrak; jangan membuat tabel paralel tanpa alasan. `?` berarti nullable.

| Tabel | Kolom utama | Constraint / catatan |
|---|---|---|
| `profiles` | id UUID PK/FK auth.users, role, created_at | role admin/employee; default employee; hanya provisioning terpercaya dapat mengubah role |
| `departments` | id, code, name, is_active | code unique, name nonempty; nonaktif bukan delete |
| `employees` | id, profile_id?, employee_code, full_name, department_id, manager_id?, position, hire_date, end_date?, employment_type, status, phone?, address?, birth_date?, emergency_contact?, nik_demo? | unique profile_id dan employee_code; end_date >= hire_date; active/inactive; permanent/contract/intern; manager_id anti-siklus |
| `office_locations` | id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active | satu row aktif/singleton; valid range; start < end, grace dalam batas; timezone fixed WITA |
| `attendances` | id, employee_id, work_date, office_id, department_id, check_in_at, check_out_at?, in_photo_path, out_photo_path?, in_lat, in_lng, in_accuracy_m, in_distance_m, out_lat?, out_lng?, out_accuracy_m?, out_distance_m?, in_office_lat, in_office_lng, in_radius_m, out_office_lat?, out_office_lng?, out_radius_m?, scheduled_start, scheduled_end, grace_minutes, late_minutes | unique employee_id+work_date; checkout >= checkin; photo paths unique per event; snapshot jadwal; bukti immutable |
| `leave_requests` | id, employee_id, leave_type, start_date, end_date, reason, evidence_path?, status, assigned_manager_id?, approval_stage, manager_reviewed_by?, manager_reviewed_at?, manager_note?, reviewed_by?, reviewed_at?, review_note?, created_at | pending (manager/hr/returned) atau terminal (approved/rejected/cancelled + completed); range valid; overlap dicek transaksi; reviewer profil atasan/admin |
| `leave_approval_logs` | id, leave_request_id, actor_profile_id, actor_role_label, action, note?, created_at | append-only audit riwayat keputusan izin; ON DELETE RESTRICT; immutable trigger |
| `employee_documents` | id, employee_id, document_type, version, storage_path, mime_type, size_bytes, status, reviewed_by?, reviewed_at?, review_note?, created_at | unique employee_id+type+version dan storage_path; pending/verified/rejected; immutable path |
| `salary_components` | id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate | unique employee_id+effective_from; effective_from hari pertama bulan; nonnegative integer IDR |
| `payroll_periods` | id, period_start, period_end, status, finalized_by?, finalized_at? | unique period_start; bulan kalender; draft/finalized |
| `payroll_records` | id, period_id, employee_id, employee_code_snapshot, name_snapshot, department_id, department_name_snapshot, base_salary, fixed_allowance, meal_rate, present_days, meal_total, overtime, bonus, deduction, gross, net, payment_status, paid_at? | unique period_id+employee_id; formula dan nonnegative constraints; unpaid/paid; immutable setelah final kecuali payment status |
| `attendance_daily_facts` | employee_id, work_date, department_id, status, leave_type?, is_late, late_minutes, is_incomplete, refreshed_at | PK employee_id+work_date; status present/leave/absent/pending; admin-only |
| `etl_runs` | id, run_type, range_start?, range_end?, started_by, started_at, finished_at?, status, rows_read, rows_written, rows_rejected, error_summary? | import_employees/attendance_facts; success/failed; admin-only; no raw PII |

`employees.profile_id` nullable agar import bisa membuat master tanpa akun; tidak menambah jumlah Auth users. Data dummy tambahan opsional hanya jika jelas ditandai sebagai dataset simulasi dan tidak memiliki akun. Baseline demo empat employee dengan histori sintetis. Tanggal hire/end untuk fakta historis tidak mengikuti status login sekarang; `status` dan periode efektif mengatur akses saat ini. Buat unique indexes untuk kode, profile, attendance day, period, storage path; index FK, attendances(work_date, department_id), leave_requests(employee_id,start_date,end_date,status), facts(work_date,department_id), payroll_records(period_id,department_id), documents(employee_id,document_type). Cegah satu storage object direferensikan sebagai dua bukti melalui validasi transaksi (termasuk lintas kolom in/out). Gunakan lock per employee dan serialize proses terkait payroll finalization; semua operasi historis yang dapat memengaruhi periode final harus ditolak, kecuali pembayaran simulasi.

```mermaid
erDiagram
    PROFILES |o--o| EMPLOYEES : linked_account
    DEPARTMENTS ||--o{ EMPLOYEES : contains
    EMPLOYEES ||--o{ ATTENDANCES : records
    OFFICE_LOCATIONS ||--o{ ATTENDANCES : validates
    EMPLOYEES ||--o{ LEAVE_REQUESTS : submits
    EMPLOYEES ||--o{ EMPLOYEE_DOCUMENTS : uploads
    EMPLOYEES ||--o{ SALARY_COMPONENTS : has
    PAYROLL_PERIODS ||--o{ PAYROLL_RECORDS : contains
    EMPLOYEES ||--o{ PAYROLL_RECORDS : receives
    EMPLOYEES ||--o{ ATTENDANCE_DAILY_FACTS : aggregates
    DEPARTMENTS ||--o{ ATTENDANCE_DAILY_FACTS : groups
    DEPARTMENTS ||--o{ ATTENDANCES : snapshot
    DEPARTMENTS ||--o{ PAYROLL_RECORDS : snapshot
    PROFILES ||--o{ ETL_RUNS : starts
```

### 6.1 Backend contract (RPC & queries)

Nama fungsi indikatif, kontrak stabil setelah migration. Semua RPC mendapatkan caller dari `auth.uid()`, cek role/status, validasi input, transaksi dan locking yang diperlukan. Jangan menerima `employee_id` untuk operasi mandiri; resolve server-side. Jangan memperbolehkan client menentukan reviewer, timestamp, status final, role, gross/net atau distance. Error response gunakan kode yang stabil dan pesan Bahasa Indonesia di UI.

| Fungsi | Akses | Input inti / output |
|---|---|---|
| `update_my_profile` | employee | kolom personal yang di-whitelist; return profil |
| `admin_upsert_employee`, `admin_set_employee_status`, `admin_upsert_department` | admin | master fields; return id/status; validasi periode |
| `admin_set_office` | admin | koordinat, radius, jadwal; return config |
| `record_check_in`, `record_check_out` | employee | lat, lng, accuracy, photo_path; return record server |
| `create_leave_request`, `cancel_leave_request` | employee | jenis/rentang/alasan/path atau id; return request |
| `review_leave_request` | admin | id, decision, note; return updated status |
| `register_document` | employee | type, path, mime, size; return id/version/status |
| `review_document` | admin | id, decision, note; return status |
| `admin_set_salary_component` | admin | employee, effective_from, amounts; return id |
| `generate_payroll`, `update_payroll_draft` | admin | period atau record id+manual inputs; return draft summary |
| `finalize_payroll`, `mark_payroll_paid` | admin | period atau record id; return committed status |
| `import_employee_rows` | admin | validated JSON rows <=1000; return counts/rejections |
| `refresh_attendance_facts` | admin | start/end; return run id/count/status |
| `get_hr_analytics`, `get_hr_report` | admin | validated filters; aggregate rows & freshness |
| `get_my_summary` | employee | validated date range; own-only result |

Read sederhana dapat memakai Supabase SELECT dengan RLS. Views untuk analytics memakai `security_invoker = true` pada PostgreSQL yang mendukung, atau akses melalui admin-only RPC tanpa grant public. RPC `SECURITY DEFINER` hanya ketika diperlukan, `SET search_path = ''` dan referensi fully qualified, revoke execute dari PUBLIC/anon, grant authenticated secara eksplisit dan tetap check authorization. Jangan memberikan akses tulis langsung pada tabel kritis (revoke grant insert/update/delete untuk anon/authenticated; gunakan RPC). Policy RLS saja tidak membatasi kolom yang dapat diedit, maka whitelist kolom melalui RPC. Jangan mengandalkan client route guard sebagai kontrol data.

Kode error minimal: `AUTH_REQUIRED`, `FORBIDDEN`, `ACCOUNT_INACTIVE`, `VALIDATION_FAILED`, `OUTSIDE_RADIUS`, `GPS_INACCURATE`, `NOT_WORKDAY`, `ALREADY_CHECKED_IN`, `NO_CHECK_IN`, `ALREADY_CHECKED_OUT`, `LEAVE_CONFLICT`, `INVALID_STATUS`, `PERIOD_FINALIZED`, `MISSING_SALARY`, `UPLOAD_INVALID`, `NETWORK_ERROR`. Map ke UI tanpa menampilkan stack trace/SQL detail.

### 6.2 RLS dan Storage policy acceptance

- RLS ON semua tabel aplikasi; anon tidak dapat membaca data bisnis. `profiles` hanya own atau admin; role tidak editable. Role helper membaca profil terpercaya dan tidak menimbulkan recursion. Auth user tanpa profil/employee link valid tidak dapat mengakses data bisnis.
- Employee aktif hanya SELECT row dirinya dan record terkait; inactive tidak boleh melakukan operasi bisnis. Admin read/write via fungsi yang diizinkan. Departments/office hanya data minimal bagi employee; jangan membuka master employee lain. Employee tidak membaca salary_components, facts, etl_runs, payroll_periods global; untuk slip, own finalized records beserta metadata periode via own-safe query/RPC.
- Tiga private buckets: `attendance-photos` (JPEG <=300 KB), `employee-documents` (JPG/PNG/PDF <=1 MB), `leave-evidence` (JPG/PNG/PDF <=1 MB). Path UUID milik user; no public bucket/public URL; no overwrite; upload only prefix sendiri dan akun aktif. Read own or authorized admin; delete employee hanya orphan milik sendiri jika tidak dirujuk DB. Gunakan URL signed pendek setelah authorization. Test direct requests, bukan hanya UI.
- Password ditangani Auth; tidak ada `password` column. Supabase secret/service_role hanya untuk operasi provisioning lokal, tidak di browser/Vite atau Git. `.env.local` di-ignore. Log tanpa token, password, NIK, lokasi mentah, alasan sakit atau isi dokumen.
- Tidak ada telemetry lokasi atau PII ke pihak ketiga. Saat tugas selesai, pemilik proyek menghapus foto/dokumen test dan akun/DB proyek bila tidak diperlukan; export hanya dataset sintetis/hasil aggregate yang aman. Retensi target foto dan dokumen paling lama 30 hari setelah penilaian, dengan persetujuan anggota. Penghapusan proyek/Storage oleh admin teknis, bukan employee UI.

## 7. Information architecture & handoff UI/UX (belum desain final)

Tujuan UI/UX: pengguna HR mengelola tabel di desktop; employee dapat menyelesaikan absensi dari HP dengan sedikit langkah. Wireframe, design tokens, warna, tipografi, iconography, layout final dan prototipe Figma akan diputuskan pada tahap desain berikutnya. Jangan menganggap contoh visual diskusi sebagai pixel-perfect spec.

| Route | Role | Isi minimal |
|---|---|---|
| `/login` | public | email, password, show password, error, notice demo |
| `/admin/dashboard` | admin | KPI, tren ringkas, quick actions, stale label |
| `/admin/employees` | admin | list, filter, create/edit, detail, tab departments |
| `/admin/attendance` | admin | tanggal, filter, list, evidence preview |
| `/admin/leaves` | admin | tabs pending/history, approve/reject dialog |
| `/admin/documents` | admin | list, status, preview private, review dialog |
| `/admin/payroll` | admin | salary setup, period list, draft detail, final confirm |
| `/admin/analytics` | admin | filters, charts, drilldown summary, export |
| `/admin/data` | admin | import preview, ETL run, history, export tabs |
| `/admin/settings` | admin | office coordinates, radius, hours, password |
| `/employee/dashboard` | employee | attendance card, leave status, profile progress |
| `/employee/attendance` | employee | location, camera, preview, submit, history tab |
| `/employee/leaves` | employee | form, history, status, cancel pending |
| `/employee/profile` | employee | personal/master read-only, documents tab |
| `/employee/payroll` | employee | finalized payslips, details, PDF |
| `/employee/settings` | employee | password, logout, privacy notice |
| `/403`, `*` | any | access denied / not found, back to dashboard |

Root `/` redirects berdasarkan sesi dan role; refresh deep link harus bekerja di Vercel (SPA rewrite). Sidebar desktop admin; mobile employee gunakan bottom navigation untuk Dashboard, Absensi, Izin, Profil; Payroll/Settings tetap mudah ditemukan (mis. menu lainnya). Tidak ada landing page marketing wajib. Employee routes tidak boleh memuat tabel HR. Group related screens menjadi tabs, jangan menduplikasi halaman tanpa fungsi.

**Required UI states:** loading/skeleton, empty, error/retry, success toast yang muncul hanya setelah server success, permission denied, upload progress, form invalid, disabled submit, confirmation destructive/final, offline/network fail, session expired, stale data, access denied. Kamera preview responsif, tombol besar, countdown bukan wajib. Error tidak hanya warna; label input, keyboard/focus terlihat, text contrast WCAG AA target, touch target minimal 44x44 CSS px. Uji viewport 360, 390, 768, 1280 dan 1440 px. Format `Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})`; waktu display WITA konsisten dengan server, tanggal format Indonesia. Jangan menampilkan NIK penuh di dashboard/list/CSV. Tidak ada notifikasi lokasi kontinu.

**Wireframe prioritas desain berikutnya:** login → admin dashboard → employee dashboard → attendance mobile (normal + denied + outside + success) → employee/profile/documents → leave request + approval → payroll draft + payslip → analytics → data management → settings. Desain kedua role dalam satu design system dan siapkan reusable components (buttons, inputs, data table, chips, dialog, chart card, empty state, upload, camera preview).

## 8. Non-functional requirements

| ID | Kebutuhan | Target / acceptance |
|---|---|---|
| NFR-01 | Cost | Rp0 infrastruktur; tidak ada plan/API berbayar, domain bawaan |
| NFR-02 | Performance | Untuk 5 akun dan dataset <= 1000 master rows/366 hari, operasi normal target <3 s pada koneksi wajar; upload/cold start dipisah; ukur aktual tanpa mengklaim SLA |
| NFR-03 | Responsive | HP 360 px sampai desktop 1440 px; tidak ada horizontal scroll seluruh halaman; tabel boleh scroll internal |
| NFR-04 | Security | RLS, private Storage, server checks, no secret leak, direct API isolation tests lulus |
| NFR-05 | Reliability | Data tetap ada setelah reload/logout; transaksi unik; retry aman; tidak ada fake success |
| NFR-06 | Maintainability | TypeScript strict, reusable modules, migrations, README, lint/build/test clean, no unused dead code |
| NFR-07 | Accessibility | Keyboard, label, focus, contrast, error text, meaningful chart labels |
| NFR-08 | Privacy | Data sintetis, consent kamera/lokasi, minimal data, private file, cleanup plan |
| NFR-09 | Compatibility | Uji Chrome desktop/Android; Safari iOS jika tersedia, catat browser/perangkat yang belum diuji |
| NFR-10 | Observability | Error user-friendly, log ringkas tanpa data sensitif, ETL run counts, manual dashboard usage checks |

Tidak menjanjikan uptime produksi, compliance payroll, keamanan anti-fraud, atau performa enterprise. Jika perangkat atau fitur browser tidak tersedia, jelaskan keterbatasan; jangan mengganti hasil dengan data sukses palsu.

## 9. Struktur repository dan coding conventions

```
peopleinsight/
  AGENTS.md
  README.md
  docs/
    PRD_PeopleInsight.md
    UI_UX.md                 # tahap desain berikutnya
    ERD.md
    TEST_REPORT.md
    DEPLOYMENT.md
  src/
    app/                     # router, providers, layout
    components/              # reusable UI, ui/ shadcn
    features/
      auth/
      employees/
      attendance/
      leaves/
      documents/
      payroll/
      analytics/
      data-management/
      settings/
    lib/                     # Supabase client, format, validation
    types/                   # generated DB types + domain types
    styles/
    main.tsx
  supabase/
    migrations/
    seed.sql                 # synthetic business data only
    tests/                   # RLS + SQL acceptance checks
  scripts/
    provision_demo_users.*   # local, no hardcoded secrets
    generate_demo_data.py
    validate_csv.py
  tests/
    unit/
    e2e/
  .env.example
  .gitignore
  package.json
  package-lock.json
  vercel.json
```

Gunakan folder per feature, service/data adapter terpisah dari UI, Zod schema untuk input, type hasil RPC, handle error konsisten. Jangan membuat abstraction berlebihan. Gunakan satu package manager (npm) dan lockfile. `.env.example` hanya `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (atau anon key bila project memakai legacy), value placeholder. Secret untuk provisioning lokal hanya pada environment yang tidak diekspos Vite. Bila generate DB types memerlukan CLI/auth, sediakan langkah dokumentasi; jangan menyimpan token CLI. Gunakan `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`; tambahkan `npm run test:e2e` bila Playwright tersedia. Test DB memakai environment khusus/local Supabase bila tersedia, atau project Free dev terpisah dalam kuota dan dengan persetujuan; jangan mereset production.

## 10. Test plan dan acceptance checklist

Buat test fixture reproducible dengan fixed date untuk unit/SQL tests, 4 employee x 1–3 bulan sejarah sintetis, kasus telat, leave, absent, incomplete, dan salary versions. Jangan menambahkan bypass waktu/role/GPS pada kode produksi. Mock perangkat hanya di automated tests; UAT nyata menggunakan browser HTTPS. Simpan hasil PASS/FAIL/BLOCKED + evidence screenshot tanpa PII.

| Test ID | Skenario | Expected result |
|---|---|---|
| T01 | Login valid admin dan employee, login salah, logout | role redirect benar; error generik; cache dibersihkan |
| T02 | Anonymous/employee akses admin URL, REST, RPC | 403/permission denied atau tidak ada rows; tidak ada mutasi |
| T03 | Employee A baca/edit employee B dan coba ubah role/jabatan | ditolak, data unchanged |
| T04 | Nonaktifkan employee dengan sesi aktif | transaksi dan akses bisnis ditolak |
| T05 | Admin CRUD master, duplicate code, nonaktif departemen | valid tersimpan; duplicate invalid; history tetap |
| T06 | Employee edit personal, submit tanggal/NIK invalid | valid tersimpan; invalid ditolak client dan backend |
| T07 | Upload file valid, oversized, wrong MIME, wrong prefix | valid private; invalid ditolak; no public URL |
| T08 | Employee B meminta signed URL dokumen/foto A | ditolak; admin berwenang dapat preview |
| T09 | Re-upload dokumen, reject tanpa alasan, verify | version baru; alasan wajib; status benar |
| T10 | GPS di dalam radius dan accuracy valid, foto tersedia | check-in satu row, waktu server benar |
| T11 | GPS luar radius / accuracy >50 / denied / timeout / kamera denied | tidak ada record sukses; error spesifik |
| T12 | Radius exact boundary, invalid lat/lng, distance spoof client | full-precision server decision; input invalid ditolak |
| T13 | Double-click dan request paralel check-in | hanya satu transaksi berhasil |
| T14 | Check-out sebelum masuk / dua kali / hari berbeda | ditolak; checkout valid tersimpan satu kali |
| T15 | Leave approved memblokir attendance; pending tidak | aturan konsisten, race tidak membuat konflik |
| T16 | Leave overlap, weekend-only, reject tanpa alasan | ditolak; status terminal tidak bisa diedit |
| T17 | Employee submit, admin approve, employee melihat status | pending -> approved; own-only |
| T18 | Payroll contoh 20 hadir, formula manual Rp5.400.000 | angka server cocok, integer; negative net ditolak |
| T19 | Generate payroll bulan berjalan atau komponen tidak ada | tidak dapat final; pesan actionable |
| T20 | Final payroll lalu edit master/komponen/regenerate | slip snapshot tetap, mutasi final ditolak |
| T21 | Employee A akses slip B; draft sebelum final | ditolak; own final PDF benar dan berlabel SIMULASI |
| T22 | Payroll paid update | status berubah; nominal tetap; tidak ada transfer |
| T23 | CSV valid + missing + duplicate + department invalid | preview/commit/reject counts cocok; retry idempotent |
| T24 | ETL run dua kali dengan sumber sama | fakta identik tanpa duplicate; log dua run |
| T25 | ETL failure/empty range/zero denominator | fakta sebelumnya aman; error log; N/A bukan nilai fiktif |
| T26 | Analytics filter & manual SQL expected | KPI/chart/CSV reconcile; stale label jika belum refresh |
| T27 | Export CSV string formula/PII | formula dinetralisir; field sensitif tidak ada |
| T28 | Mobile & desktop, direct route refresh, permission messages | layout sesuai; deep link bekerja; state jelas |
| T29 | Build/lint/typecheck/secret scan dan deploy | semua checks lulus; tidak ada secret dalam bundle/repo |
| T30 | Lima akun UAT dan smoke test link HTTPS | flow utama berfungsi, catat bug/perangkat/hasil aktual |

**Fixture KPI sederhana:** 2 employee aktif selama 5 hari kerja = 10 expected employee-days. 7 check-in (termasuk 2 late, 1 incomplete), 2 approved leave, 1 absent; seluruh hari sudah berakhir. Expected presence 70%, late rate 2/7 = 28,57%, absent 10%, leave 2 hari, incomplete 1. Semua state eksklusif menjumlah 10. Gunakan fixture ini untuk verifikasi SQL dan UI.

### 10.1 Definition of Done

- Seluruh M01–M09 acceptance criteria WAJIB lulus dan bugs blocker ditutup; jika belum lulus, beri status incomplete dan revisi scope bersama tim, bukan menyatakan berhasil.
- Lima akun sudah tersedia dan login; tidak ada public signup atau role escalation. Data tersimpan di Supabase, private file dan RLS diverifikasi.
- Attendance camera/location diuji pada HP HTTPS di dalam dan luar radius; limitation GPS spoof dicatat.
- Leave, payroll final PDF, ETL idempotent, KPI dan CSV berjalan dengan data database.
- `npm run build`, lint, typecheck, unit tests dan acceptance scripts lulus; hasil E2E/UAT didokumentasikan termasuk yang belum dapat dijalankan.
- Link online, repo, migration, README setup/deploy, dataset sintetis, PPT dan laporan tersedia; biaya tambahan infrastruktur Rp0.

## 11. Development milestones dan pembagian tim

Durasi empat minggu hanya asumsi planning sebelumnya, bukan deadline dari dosen. Gunakan gate, bukan hari kalender sebagai syarat berpindah tahap. Jangan menjalankan semua modul sekaligus melalui AI.

| Gate | Output | Exit criteria |
|---|---|---|
| G0 — Planning/UI | PRD disetujui, user flow, wireframe, ERD draft | desain baseline disetujui; belum implementasi fitur |
| G1 — Foundation | Vite setup, migration, RLS, Auth, role, master | T01–T05, build; tidak ada privileged key browser |
| G2 — ESS/Documents | profil, private storage, upload/review | T06–T09, role isolation |
| G3 — Attendance/Leave | office, camera/GPS, RPC, workflow izin | T10–T17, termasuk uji HP dan concurrency |
| G4 — Payroll | salary, period, draft/final, PDF | T18–T22, manual reconcile |
| G5 — Data/Analytics | CSV import, facts, SQL views, charts, report | T23–T27, data real dari DB |
| G6 — Release | hardening, test, deploy, dokumentasi, presentasi | T28–T30 dan Definition of Done |

| Anggota | Tanggung jawab usulan |
|---|---|
| 1 | Project lead, integrasi, repository/deployment |
| 2 | UI/UX, design system, responsive frontend |
| 3 | Database, RLS, Auth, RPC, storage |
| 4 | Feature integration (attendance, leave, payroll) |
| 5 | Data pipeline, analytics, QA, dokumentasi |

Pembagian fleksibel; bila AI menulis kode, manusia tetap melakukan review, memahami alur, memegang kredensial dan menjalankan UAT. Pemilik deployment adalah satu orang; anggota lain tidak membutuhkan akun Vercel berbayar. Jangan menambahkan fitur di luar scope sebelum G6.

## 12. Deployment runbook (ringkas)

1. Pemilik membuat Supabase Free project; pastikan plan Free, tanpa add-on. Catat project URL dan publishable key di env lokal. Jangan kirim secret ke AI/chat atau repository.
2. Jalankan migration versi terurut di project dev yang disetujui; verifikasi RLS/grant/policies/buckets. Seed departemen, kantor (koordinat test ditentukan anggota), employee master sintetis, histori dan salary untuk bulan selesai. Jangan seed password dalam SQL.
3. Buat 5 Auth users secara manual melalui Dashboard atau provisioning script lokal terpercaya, link `profiles`/`employees`; role admin hanya melalui admin teknis. Nonaktifkan public signups. Gunakan akun/pw unik dan bagikan privat. Jangan mengaktifkan SMTP berbayar.
4. Jalankan tests dan build. Deploy dari repo personal pemilik pada Vercel Hobby, set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, output `dist`, SPA rewrite, HTTPS, no secret key. Set Supabase site URL/redirect allowlist sesuai domain bila diperlukan. Konfirmasi app tidak memuat data sebelum auth.
5. Smoke test link pada dua perangkat dan dua role; uji permission, deep link, RLS, upload. Pantau usage Supabase/Vercel, cek project tidak paused sebelum demo. Jika tidak bisa deploy tanpa bayar, dokumentasikan blocker dan gunakan alternatif free yang disetujui tim atau demo lokal dengan database Free; jangan upgrade diam-diam.
6. Backup source migrations dan dataset sintetis (bukan kredensial atau foto asli); reset/delete demo data hanya melalui prosedur terkontrol. Siapkan video/screenshot cadangan dari demo yang benar-benar dijalankan.

## 13. Risiko dan keputusan trade-off

| Risiko | Mitigasi / batasan |
|---|---|
| Scope terlalu besar | Gate berurutan; cut fitur kosmetik dulu; review jika deadline pendek |
| Free project paused/kuota berubah | Monitor usage, restore sebelum demo, cek pricing; tidak membeli upgrade |
| Vercel Hobby collaboration | Satu owner personal untuk deploy; CLI dari checkout bila perlu |
| Email auth dibatasi | Pre-provision lima akun; change password setelah login; reset manual |
| Kamera/GPS denied atau accuracy buruk | Permission eksplisit, retry, radius wajar, test di lokasi; jangan bypass server |
| GPS/foto dapat dipalsukan | Dokumentasikan bukan anti-fraud; tidak pakai face recognition |
| Kebocoran dokumen/gaji | Sintetis, RLS, private Storage, no secrets, tests direct API |
| Perhitungan payroll salah | Formula integer, snapshot, manual test, tanpa pajak/BPJS/prorata |
| Analytics menyesatkan | Definisi KPI, denominator, freshness, reconcile fixture |
| AI membuat mock/hallucination | Wajib inspect repo, test evidence, tidak claim sukses tanpa hasil |
| Anggota tidak menguasai kode | Review per gate, demo alur, dokumentasi dan pembagian modul |

## 14. Deliverables akademik dan demo

**Website:** link HTTPS, 5 akun demo privat, role dan seluruh fitur wajib; tidak memberikan kredensial di PPT publik. **Repository:** source code, migration SQL, data generator, README, PRD, UI/UX, ERD, test report, deployment guide. **PPT:** 10–12 slide — judul, masalah, solusi, target/5W+1H, fitur, user journey, arsitektur & ERD, ETL/KPI, demo, hasil test, biaya & batasan, kesimpulan. **Laporan:** cover/identitas, pendahuluan, rumusan masalah, tujuan/manfaat, landasan konsep HRIS & data, 5W+1H, metode/perancangan, implementasi, hasil testing, analisis biaya/limitasi, kesimpulan, referensi dan lampiran. Gunakan hasil pengujian yang benar-benar terjadi.

**Demo sequence:** login employee HP → profil/dokumen SAMPLE → check-in dengan GPS/foto (di hari kerja; tunjukkan validasi lokasi) → ajukan izin tanggal besok → login HR desktop → lihat attendance masuk, verifikasi dokumen dan approve izin → buka payroll bulan lalu yang sudah memiliki histori, generate/finalize → employee lihat PDF → HR refresh ETL dan dashboard/export CSV. Siapkan data historis yang valid agar presentasi tidak bergantung pada menunggu akhir bulan atau waktu check-out. Tunjukkan keterbatasan keamanan dan anggaran dengan transparan.

## 15. Referensi teknis resmi dan asumsi terbuka

Verifikasi paket/dokumentasi pada 8 Desember 2026 (cek kembali sebelum deploy karena ketentuan dapat berubah):

- Supabase Pricing: https://supabase.com/pricing
- Supabase Billing: https://supabase.com/docs/guides/platform/billing-on-supabase
- Supabase Project Pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase Auth SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Supabase User Management: https://supabase.com/docs/guides/auth/managing-user-data
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Storage Access Control: https://supabase.com/docs/guides/storage/security/access-control
- Vercel Hobby: https://vercel.com/docs/plans/hobby
- Vercel Limits: https://vercel.com/docs/limits
- Vercel Git: https://vercel.com/docs/git
- MDN Geolocation: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition
- MDN Accuracy: https://developer.mozilla.org/en-US/docs/Web/API/GeolocationCoordinates/accuracy
- MDN Camera: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia

**Asumsi/keputusan PM yang masih dapat direvisi:** nama PeopleInsight, satu admin dan empat employee, Bahasa Indonesia, timezone WITA, weekday/jam kerja default, radius dan accuracy threshold, dua belas tabel (termasuk dua tabel ETL baru), payroll bulan selesai dan tanpa prorata, pre-provision akun (bukan signup publik), satu pemilik deployment, durasi empat minggu. Nama perusahaan fiktif, koordinat uji, deadline dosen, kemampuan anggota, identitas visual, dan desain Figma belum ditentukan. Semua ini tidak menghalangi perencanaan UI/UX dan tidak boleh diisi dengan data pribadi asli oleh AI.

**Status saat dokumen dibuat:** PRD rancangan saja. Website, database, akun, migration, hosting, test, PPT, dan laporan final belum dibuat. ERD di sini merupakan rancangan konseptual; detail migration perlu direview saat G1. Tahap selanjutnya G0: UI/UX planning dan wireframe. Lihat AGENTS.md untuk aturan kerja coding agent.

## 16. Adendum HRIS 2.0 (G7 & G8)

Ekstensi pasca-G6 tetap mempertahankan anggaran Rp0, batas 5 akun demo, timezone `Asia/Makassar` (WITA), serta integritas keamanan server-side:

- **G7 — Kebijakan & Saldo Cuti (`0007_advanced_leave_management.sql`):** Jenis cuti dinamis (`leave_types`), kebijakan berversi dengan eligibilitas immutable (`leave_policies`, `leave_policy_eligibilities`), penetapan per karyawan anti-overlap (`employee_leave_policies`), serta buku besar saldo immutable + alokasi FEFO sadar-tanggal + pembalikan terikat lot asal + carry-forward seimbang (`cf_out`/`cf_in`/`cf_exp`).
- **G8 Task 08B — Shift & Penjadwalan Kerja (`0008_g8_shifts_scheduling.sql`):** Kebijakan kerja perusahaan, master shift (reguler, fleksibel, overnight lintas tengah malam WITA, istirahat berbayar/tidak), template siklus 7/14/28 hari, jadwal per karyawan anti-overlap dengan log perubahan append-only, dan integrasi langsung ke `check_in_attendance`/`check_out_attendance`.
- **G8 Task 08C — Manajemen Lembur & Integrasi Payroll (`0009_g8_overtime.sql`):** Kebijakan tarif lembur integer IDR, pengajuan & persetujuan 2-tahap Manager → HR + verifikasi absensi aktual, pencegahan overlap & hitung ganda, serta agregasi otomatis `overtime_auto` ke payroll draft tanpa mengubah snapshot payroll final.
- **G8 Task 08D — Koreksi Absensi (`0010_g8_attendance_corrections.sql`):** Pengajuan lupa check-in/out & koreksi jam 2-tahap Manager → HR dengan bucket bukti privat `correction-evidence`, lock deterministik per karyawan/periode, dan log audit nilai sebelum/sesudah append-only.
- **G8 Task 08E — Analitik Tenaga Kerja Terpadu (`0011_g8_workforce_analytics.sql`):** Ekstensi `attendance_daily_facts` dan RPC `get_workforce_analytics` / `get_my_workforce_summary` berbasis sumber kebenaran database nyata. Data jadwal/jam historis yang belum tersedia ditampilkan sebagai `Tidak tersedia`, lembur belum disetujui & koreksi pending dikecualikan dari total disetujui, serta metrik rasio jam/cakupan dibedakan secara eksplisit sebagai indikator operasional dan bukan evaluasi kinerja formal karyawan. Panduan penerapan lengkap tersedia pada `docs/G8_RELEASE_READINESS.md`.
- **G13A — Arsitektur Enterprise (`DESIGN ONLY`):** Blueprint kesiapan Multi-Company, struktur organisasi (`business_units`, `branches`, `job_grades`, `job_positions`, `employee_assignments`, `reporting_lines`), RBAC granular berbasis scope + delegasi sementara, mesin persetujuan konfigurabel (`G13D`), serta pelaporan per perusahaan/departemen/konsolidasi grup terdokumentasi di `docs/ENTERPRISE_ARCHITECTURE_BLUEPRINT.md` dan dokumen pendamping `ENTERPRISE_*.md`. Implementasi menunggu persetujuan bertahap (`G13B` → `G13C` → `G13D` → Multi-Company).
- **G13B — Struktur Organisasi & Penugasan Lintas Departemen (`0012_g13b_organization_structure.sql`):** Implementasi tingkat kode untuk unit bisnis, cabang (terkait opsional dengan `office_locations` tanpa mengubah singleton), departemen induk-anak, job grade, job position, penugasan karyawan `primary`/`secondary`/`acting` berbatas tanggal efektif, serta garis pelaporan `solid`/`dotted` anti-siklus dengan sinkronisasi kolom master `employees` dan antarmuka `/admin/organization`.
- **G13C — Advanced RBAC & Delegasi Berbasis Scope (`0013_g13c_advanced_rbac.sql`):** Implementasi tingkat kode untuk `roles` (6 role sistem + custom role), katalog 24 `permissions` modular, `user_role_assignments` berbasis scope (`global`/`business_unit`/`department`/`branch` dengan `company` sebagai kontrak cadangan), `permission_delegations` sementara non-transitif, log audit `rbac_audit_logs` append-only, fallback kompatibel legacy admin, integrasi `get_my_permissions()` + `usePermission`, serta UI `/admin/access-control`.
- **G13C.2A — Penegakan RBAC Operasional Tingkat Database (`0014_g13c_operational_enforcement.sql`):** Integrasi otorisasi berbasis permission & scope organisasi ke seluruh RPC operasional modul 1–8, penambahan permission granular `attendance.approve`, jembatan delegasi persetujuan atasan `can_act_as_assigned_manager` yang menghormati pencabutan & kedaluwarsa seketika, pemisahan tugas payroll (`payroll.manage` vs `payroll.approve`), pembaruan kebijakan RLS & bucket Storage privat agar `finance_approver` tidak dapat mengakses PII/dokumen/foto absensi/bukti medis karyawan, serta perlindungan 100% kepemilikan self-service karyawan dan kompatibilitas fallback legacy admin.
- **G13C.2B — Penyelarasan Permission Frontend & Antrean Delegasi Terpadu:** Pembaruan `AuthContext`/`ProtectedRoute`/`AppShell`/`router.tsx` menjadi sadar permission (mendukung legacy admin fallback maupun `profiles.role = 'employee'` ber-RBAC), penyembunyian menu & tombol sensitif sesuai permission (termasuk pemisahan tugas HR vs `finance_approver` pada Payroll & Laporan CSV), serta halaman antrean persetujuan terpadu `/employee/approvals` untuk izin, lembur, dan koreksi absensi dengan tampilan konteks delegasi aktif dan pencegahan self-approval.
- **G13C.2C — Regresi Keamanan RBAC & Validasi Matriks Permission:** Audit keamanan statis menyeluruh atas `0013`, `0014`, dan integrasi frontend; perbaikan 1 temuan P1 (pencabutan `EXECUTE` helper internal dari `authenticated`) dan 1 temuan P2 (gating query/aksi `AdminDashboardPage`); serta penambahan suite `supabase/tests/g13c2_security_regression.sql`, `tests/unit/g13c2c-security-regression.test.tsx`, dan laporan kesiapan `docs/G13C2C_SECURITY_REGRESSION_REPORT.md`.
- **G13D — Mesin Persetujuan Enterprise Konfigurabel (`0015_g13d_enterprise_approval_engine.sql`):** Implementasi tingkat kode untuk `approval_workflows` berversi immutable, `approval_workflow_steps` (sekuensial & paralel `all`/`any`, 6 tipe approver, SLA & target eskalasi), `approval_instances` (snapshot saat submit, anti-duplikat), `approval_step_decisions` (append-only), integrasi non-destruktif pada modul Izin, Lembur, Koreksi Absensi, dan Payroll, serta halaman `/admin/approval-workflows`, `/admin/approval-monitoring`, dan Enterprise Inbox pada `/employee/approvals`.
- **G14 — Enterprise Multi-Company & Group Management (`0016_g14_multi_company_management.sql`):** Implementasi tingkat kode untuk `company_groups`, `companies`, `company_configs`, `user_company_memberships`, `employee_company_memberships`, kepemilikan `company_id` dengan backfill deterministik ke `PI-HQ`, aktivasi scope RBAC `'company'`, isolasi tenant ketat (termasuk terhadap legacy admin fallback), `Company Switcher` dengan isolasi cache di `AppShell`, `/admin/companies`, serta `/admin/group-dashboard` dengan pemisahan total payroll per mata uang ISO.
- **G14.1 — Enterprise Multi-Tenant Security Audit & Hardening (`0017_g14_1_tenant_isolation_hardening.sql`):** Penguatan aditif isolasi multi-tenant menutup 14 temuan terverifikasi (`F01`–`F14`): pembatasan legacy admin fallback hanya ke `PI-HQ` (rank 80), isolasi `current_active_company_id()` pada seluruh 52 tabel & 4 bucket Storage, pemisahan Payroll/ETL/Analytics/Reports/Org Tree/Leave Batch per perusahaan, trigger `company_id` & FK lintas perusahaan, isolasi G13D Approval Engine + pencegahan eksekusi ganda (`USE_APPROVAL_ENGINE`), pencegahan bypass lintas grup, masking payroll Group Dashboard bagi non-payroll, serta sinkronisasi otorisasi frontend berbasis perusahaan aktif (`usePermission`, `ProtectedRoute`, `AppShell`, `AdminCompaniesPage`, `AdminGroupDashboardPage`).
- **G9.3D–G9.3H & G15.0–G15.1 — Integrasi PostgreSQL Lokal (`0018`–`0024`) & Provisioning E2E Lokal:** Seluruh `24/24` migrasi (`0001`–`0024`) terverifikasi live pada PostgreSQL `17.12` lokal terisolasi (`127.0.0.1:54322`, Rp0, nol koneksi produksi) dengan `52/52` tabel ber-RLS, `145/145` `SECURITY DEFINER` ber-`search_path=""`, `18/18` skrip SQL acceptance lulus, `5/5` konkurensi (termasuk `pg_locks` kunci payroll kanonik `matches_canonical_payroll_key = t`), serta provisioning lokal 2 perusahaan (`PI-HQ`, `PI-SG`), 9 akun uji, dan 4 bucket privat beraset `SAMPLE`.
- **G15-A & G15-A.1–A.5 — Operational Workforce E2E Testing, Remediation & Final Acceptance (`0025` & `0026`, 20 Desember 2026) — Status `G15-A COMPLETE` (Lokal):** Migrasi aditif `0025` menutup `DEF-G15A-03` (`get_attendance_correction_logs`) dan `DEF-G15A-04` (`get_overtime_approval_logs`); migrasi aditif `0026` menutup `DEF-G15A-07` (`get_group_dashboard` kini mempertahankan setiap perusahaan ber-payroll `draft`/`finalized`/`paid` per mata uang ISO tanpa mencampur `IDR` dan `SGD`); perbaikan frontend menutup `DEF-G15A-05` (`listEmployees(activeCompanyId)` + remount `<Outlet>`), `DEF-G15A-06` (disambiguasi `!employees_department_id_fkey`, `14/14` PostgREST embed `HTTP 200`), dan `DEF-G15A-09` (normalisasi `getInitials()`). Verifikasi akhir pada lingkungan lokal terisolasi mencapai `26/26` migrasi, `52/52` RLS, `145/145` `SECURITY DEFINER`, **`18/18` SQL acceptance PASS**, `8/8` konkurensi 2-sesi PASS, `9/9` persona keamanan authenticated PASS, `108/108` unit test frontend PASS, dan Browser E2E + Visual QA Chrome `159.0.8154.112` (`28` PNG lintas `1440`/`1280`/`768`/`390` px, `0` error) PASS dengan `0` defect terbuka. Produksi tetap belum dideploy dan gerbang **G15-B** menunggu persetujuan pemilik.

- **G15-B.1 & G15-B.2 — Payroll Management E2E & Enterprise Analytics, ETL, Reporting & Admin Operations E2E (`0027` & `0028`, 20 Desember 2026) — Status `G15-B.1 COMPLETE` & `G15-B.2 COMPLETE` (Lokal):** Migrasi aditif `0027` menuntaskan seluruh integritas Payroll Management & Enterprise Approval (`10/10` defect `CLOSED`, `19/19` SQL acceptance, `8/8` konkurensi, `42/42` authenticated, `23/23` Browser E2E). Migrasi aditif `0028` memperluas ekosistem Analitik, ETL, Reporting, & Group Dashboard secara backward-compatible: 6 domain Enterprise HR Analytics, ETL tunggal `refresh_attendance_facts_v2` (`full`/`incremental`/`retry` + `duration_ms` + single-pass CTE `ot_daily` `3.0×` lebih cepat), Enterprise Group Dashboard v2 (`get_group_dashboard_v2` dengan hari kerja cuti aktual, filter organisasi/tanggal lengkap, segregasi ketat `IDR`/`SGD`, & isolasi `department_manager`), 11 laporan `get_hr_report` ber-RBAC granular dengan ekspor **CSV**, **OOXML Excel `.xlsx` zero-dependency**, dan **Landscape A4 PDF**, serta audit trail append-only `public.report_export_logs` (`53/53` RLS, `152/152` `SECURITY DEFINER`). Seluruh `9/9` defect G15-B.2 (`DEF-G15B2-01`–`09`) **`CLOSED`**, `20/20` SQL acceptance PASS, `2/2` ETL concurrency PASS, `29/29` 8-persona authenticated PASS, `23/23` Browser E2E Chrome `159.0.8154.112` (`19` PNG `1440/1280/768/390px`) PASS, `116/116` unit test PASS, anggaran tetap `Rp0`, DB produksi tetap tidak tersentuh, dan **STOP sebelum G15-B.3**.


## Addendum G15-B.3 — Enterprise RBAC, Delegasi & Approval Engine (2026-12-21)
- Seluruh alur RBAC berbasis scope (`global`, `company`, `business_unit`, `department`, `branch`), delegasi sementara (buat, ubah, cabut, anti-re-delegation), workflow berversi (sequential, parallel `ALL`/`ANY`, SLA & eskalasi), serta notifikasi deduplikasi telah diverifikasi secara lokal melalui migrasi `0029`.
- Laporan lengkap: `docs/G15_B3_FINAL_ACCEPTANCE_REPORT.md`.
- Catatan produksi: Penerapan ke lingkungan cloud/staging dan UAT produksi tetap memerlukan persetujuan terpisah pemilik proyek.


---
## Addendum G15-B.4 — Core HR, Lifecycle, Attendance/GPS/Shift/Reconciliation & Sistem Desain Prussian & Celadon (2026-12-25)
- **Penyelesaian G15-B.4 (`COMPLETE` — Lokal Terisolasi):** Seluruh penguatan aditif Core HR (`M01–M04`, `EXP-1..3` pada migrasi `0030`) serta Attendance/GPS/Shift/Reconciliation (`DEF-G15B4-01`, `M05–M08`, `EXP-4` pada migrasi `0031`) telah terverifikasi secara lokal (`31/31` migrasi, `64/64` RLS, `174/174` `SECURITY DEFINER`, `33/33` SQL acceptance, `22/22` authenticated JWT + `ANON_KEY`, `8/8` concurrency `pg_locks`, `12/12` `J1–J12` Browser E2E, `16/16` Visual QA 4 viewport, `125/125` Vitest).
- **Sistem Desain Resmi Aktif:** Palet **Prussian & Celadon** (`#13222E` sidebar Prussian, `#2F6660` primary Deep Teal, `#F4F7F6` canvas Warm Celadon, `#98C4BA` Celadon accent, `#C58A34` amber chart accent, token border semantik CSS variable, ikon Lucide SVG pada `StatusChip`, `overflow-x: clip`, skeleton shimmer `MetricCard`, timezone dinamis per entitas aktif).
- **Batasan Cakupan & Status Produksi:** Fitur kepatuhan/kompensasi lanjutan seperti **PPh 21/TER, BPJS, prorata, THR, pesangon, dan transfer bank riil tetap di luar cakupan G15-B.4 (masuk perencanaan G15-B.5+)**. Aplikasi berstatus **local isolated dev, belum production-ready / belum dideploy**.
- **Laporan Resmi:** `docs/G15_B4_FINAL_ACCEPTANCE_REPORT.md` & 9 laporan pendamping `docs/G15_B4_*.md`.


---

## Addendum G15-B.5 — Payroll Expansion & Compensation (COMPLETE — Local Isolated Dev)

Pada milestone **G15-B.5**, modul penggajian (`Payroll`) diperluas secara aditif (`0032` & `0033`) dengan tetap mempertahankan kebijakan **simulasi non-filing & Rp0 infrastruktur** (tanpa integrasi DJP/BPJS/CPF riil maupun transfer bank riil):

1. **Prorata & Integrasi Attendance Lock (`0032`):** Perhitungan gaji pokok & tunjangan tetap kini mendukung prorata otomatis berbasis irisan kontrak efektif (`employee_contracts` & `employee_offboardings` dari `0030`) serta tautan deterministik ke `attendance_locked_periods` dan konsumsi teraudit `post_lock_adjustment_queue` (`0031`).
2. **Multi-Country Statutory Simulation Engine (`0032`):**
   - Entitas Indonesia (`PI-HQ`, IDR, `Asia/Makassar`): Simulasi PPh 21 TER berbasis tabel bracket PP 58/2023 (Kategori A/B/C, metode `gross` & `gross_up`) serta simulasi BPJS Kesehatan (plafon upah `Rp12.000.000`) & BPJS Ketenagakerjaan (JHT, JP plafon `Rp10.042.300`, JKK, JKM).
   - Entitas Singapura (`PI-SG`, SGD, `Asia/Singapore`): Terisolasi penuh pada aturan simulasi SG (`CPF_SG_SIM_2025`, wage ceiling `SGD 7.400`), dengan PPh 21 dan BPJS Indonesia dijamin `0`.
3. **Off-Cycle Payroll (`0033`):** Mendukung simulasi **THR proporsional** berbasis masa kerja (`<1 bln = 0`, `1..11 bln = m/12`, `>=12 bln = 1.0`) dan **Final Settlement** yang terhubung ke offboarding tereksekusi serta sisa saldo cuti, seluruhnya idempoten dan immutable saat difinalisasi.
4. **Controlled Revision Runs & Bank Batch CSV Sintetis (`0033`):** Revisi pasca-finalisasi hanya dilakukan secara append-only (`payroll_revision_runs`) dengan penegakan Segregation of Duties (`approved_by <> requested_by`) di PostgreSQL tanpa mengubah snapshot periode final asal. Ekspor CSV bank transfer hanya menerima sumber `finalized` dan wajib berlabel `SIMULATION_ONLY` + checksum `SHA-256`.
5. **Payslip PDF v2 & UI Payroll Prussian & Celadon:** Seluruh antarmuka Payroll Admin/ESS dan Payslip PDF v2 telah diselaraskan ke sistem desain resmi **Prussian & Celadon** (`#13222E`, `#2F6660`, `#F4F7F6`), menggunakan timezone perusahaan aktif secara dinamis, dan membawa disclaimer netral `SIMULASI - BUKAN DOKUMEN PAJAK/BANK RIIL` (0 teks `"simulasi akademik"`).
6. **Status Kesiapan:** **G15-B.5 COMPLETE pada local isolated dev** (`33/33` migrasi, `73/73` RLS, `192/192` safe `SECURITY DEFINER`, `129/129` Vitest, `25/25` SQL acceptance, `22/22` authenticated JWT, `6/6` concurrency `pg_locks`, `6/6` E2E + `12/12` Visual QA, `4/4` sub-ms `EXPLAIN ANALYZE`). Belum production-ready dan belum dideploy.


---

## Addendum G15-B.6 — Enterprise Integration & System Reliability (COMPLETE — Local Isolated Dev)

Pada milestone **G15-B.6**, PeopleInsight HRIS 2.0 diperluas secara aditif (`0034`) dengan fondasi integrasi enterprise dan audit reliabilitas sistem tanpa memanggil layanan eksternal riil dan tetap berbiaya Rp0:

1. **Transactional Outbox, Webhook SSRF-Hardened & Dead-Letter Queue (`0034`):** Mendukung enqueue event idempoten (`emit_integration_event`), pengambilan batch paralel bebas duplikasi (`claim_outbox_events_for_delivery` via `FOR UPDATE SKIP LOCKED`), pencatatan attempt append-only immutable dengan backoff eksponensial & eskalasi otomatis ke `dead_letter`, serta `replay_dead_letter_event` dengan alasan wajib. URL webhook dibatasi pada `https://` / `http://127.0.0.1` dan memblokir alamat metadata cloud (`169.254.169.254`).
2. **Scoped Synthetic API Keys (`0034`):** Penerbitan API key sintetis (`pi_sim_...`) bersifat tampil-sekali; database hanya menyimpan `key_prefix` dan `key_hash_sha256` (0 plaintext), mendukung verifikasi scope, rate limit, masa berlaku, isolasi perusahaan, dan pencabutan satu klik.
3. **System Reliability & Invariant Audit (`0034`):** Audit langsung terhadap katalog PostgreSQL & antrean outbox perusahaan aktif (`run_system_reliability_audit`), ditampilkan pada konsol `/admin/integrations` (Prussian & Celadon, khusus role berwenang `access_control.manage` / `organization.manage`).
4. **Penutupan 2 Polish Minor P3 (`DEF-G15B4-UI-MINOR-01` & `02`):** Seluruh label `"akademik"` dan `"WITA"` statis pada `LoginPage`, `FreshnessBanner`, `AdminDashboardPage`, dan `AdminAnalyticsPage` telah diganti dengan konteks enterprise multi-entitas dan zona waktu perusahaan dinamis; layout topbar mobile `390px` di `AppShell.tsx` telah dirapikan tanpa overflow.
5. **Status Kesiapan:** **G15-B.6 COMPLETE pada local isolated dev** (`34/34` migrasi, `78/78` RLS, `202/202` safe `SECURITY DEFINER`, `133/133` Vitest, `8/8` SQL acceptance, `10/10` authenticated JWT, `4/4` concurrency `pg_locks`, `5/5` E2E + `9/9` Visual QA, `4/4` sub-ms `EXPLAIN ANALYZE`). Belum production-ready dan belum dideploy.
