# PeopleInsight — Product Requirements Document (PRD)

> **Integrated HRIS & People Analytics**  
> Tagline: Manage People. Understand Data.  
> Versi dokumen: 1.1 | 18 Desember 2026 | Status: scope HRIS 2.0 disetujui; status validasi implementasi dicatat di `docs/PROGRESS.md` dan `docs/TEST_REPORT.md`
> Pemilik produk: kelompok mahasiswa (5 anggota) | Penggunaan: akademik, nonkomersial

Dokumen ini adalah sumber acuan utama untuk developer dan AI coding agent (Codex atau lainnya). Kata **WAJIB** berarti acceptance blocker; **OPSIONAL** berarti tidak menghalangi kelulusan MVP. Jangan menganggap fitur telah selesai sebelum acceptance test dijalankan dan hasilnya dicatat. Perubahan ruang lingkup harus diperbarui dalam PRD terlebih dahulu.

## 1. Ringkasan eksekutif

PeopleInsight adalah aplikasi HRIS berbasis web untuk satu perusahaan fiktif. HR mengelola karyawan, lokasi kantor, absensi, pengajuan izin, dokumen, payroll sederhana, kebijakan/saldo cuti, dan dashboard analitik. Karyawan melakukan onboarding, absensi mandiri melalui kamera serta lokasi browser, mengajukan izin melalui alur persetujuan atasan/HR, dan melihat slip gaji sendiri. Data operasional diolah menggunakan pipeline batch SQL sehingga dapat menghasilkan informasi manajerial dan laporan. Produk berfungsi dengan autentikasi, database dan storage cloud; keberadaan source code bukan bukti deployment atau acceptance selesai.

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

Termasuk dalam scope HRIS 2.0 yang disetujui: hierarki atasan langsung, persetujuan izin bertahap oleh atasan lalu HR, jenis cuti dan kebijakan berversi, kelayakan/penugasan kebijakan, akrual serta carry-forward/expiry, dan buku besar saldo cuti yang immutable. Fitur ini tetap untuk data sintetis dan tidak mengubah payroll simulasi.

Tidak termasuk: rekrutmen, performance scoring, payroll bank/PPh 21/BPJS/THR/pesangon, OCR, face recognition/liveness, anti-fake GPS, notifikasi email/WhatsApp, native app, offline attendance, multi-company, multi-office, peta eksternal, dan AI berbayar. Fitur kosmetik opsional tidak boleh menghambat gate wajib.

## 3. Persona, role, user journey

**Admin (HR):** mengelola data master, menentukan kantor, memeriksa absensi dan dokumen, mengatur kebijakan cuti, menyetujui tahap HR, memproses payroll, menjalankan ETL dan membaca laporan agregat. **Employee:** memperbarui profil sendiri, mengunggah dokumen sendiri, check-in/out, mengajukan izin, dan membaca data/gaji sendiri. Employee yang memiliki bawahan juga memperoleh kemampuan **manager** yang terbatas pada permohonan izin yang ditugaskan kepadanya; ini bukan role autentikasi baru dan tidak memberi akses umum ke data bawahan. Keduanya login dengan email + password. Hak akses tidak ditentukan dari query string, localStorage atau role yang dikirim client.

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

Hak manager hanya mencakup antrean izin dengan `assigned_manager_id` yang cocok, keputusan pada tahap manager melalui RPC, serta bukti izin yang diizinkan. Manager tidak dapat membaca profil, absensi, dokumen HR lain, gaji, atau ledger bawahannya hanya karena relasi manager.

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
| EMP-06 | Hierarki atasan | Admin dapat menetapkan atau mengubah atasan langsung yang aktif dan tertaut ke akun; tolak atasan yang sama dengan karyawan, atasan tidak aktif/tidak tertaut, siklus, atau kedalaman hierarki di atas batas server. |

Kolom HR-only: employee_code, profile_id, department_id, manager_id, position, hire_date, end_date, employment_type, status. Kolom personal editable employee: full_name, phone, address, birth_date, emergency_contact, nik_demo. Email login dikelola Auth; perubahan email tidak masuk scope. Hierarki diserialisasi dan dicek agar tidak membentuk siklus; atasan harus aktif dan tertaut ke akun. Untuk menghindari sejarah analitik salah, perpindahan departemen hanya diizinkan sebelum ada transaksi untuk karyawan atau melalui pengembangan berikutnya; fakta harian dan payroll menyimpan snapshot departemen. Nonaktif berlaku segera saat admin mengonfirmasi; `end_date` adalah hari aktif terakhir (tanggal lokal hari ini pada MVP). Status inactive memblokir transaksi saat itu juga. Penjadwalan nonaktif masa depan dan reaktivasi di luar scope. Jangan backdate perubahan master setelah payroll final. Data transaksi tidak boleh hard-delete dari UI.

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
| LEAVE-01 | Buat permohonan | Employee memilih jenis izin aktif yang dikonfigurasi, tanggal mulai/selesai, alasan 5–500 karakter, dan bukti sesuai kebijakan jenis izin; default pending. |
| LEAVE-02 | Validasi rentang | Mulai >= tanggal server hari ini; akhir >= mulai; maksimum 30 hari kalender dan mengandung hari kerja. Tolak rentang bentrok pending/approved milik sendiri atau absensi yang sudah ada pada hari kerja dalam rentang. |
| LEAVE-03 | Approval | Tanpa atasan, permohonan menuju HR; dengan atasan aktif, tahap manager harus disetujui sebelum HR. Catatan wajib saat reject/return. HR hanya memutuskan tahap HR; server revalidasi overlap, absensi, snapshot kebijakan, saldo dan periode payroll final. |
| LEAVE-04 | Cancel | Employee dapat cancel permohonan sendiri yang masih pending; tidak dapat cancel approved atau mengubah status secara langsung. |
| LEAVE-05 | Riwayat | Employee melihat status dan linimasa keputusan sendiri; manager hanya melihat permohonan yang ditugaskan kepadanya; HR memfilter seluruh status, jenis dan tanggal. |
| LEAVE-06 | Jenis izin | Admin membuat/mengelola jenis aktif, batas hari, kebutuhan bukti, dan apakah jenis tersebut memakai saldo; jenis yang sudah direferensikan tidak boleh mengubah semantik `deducts_balance`. |
| LEAVE-07 | Kebijakan & kelayakan | Admin membuat versi kebijakan dengan masa berlaku, entitlement, metode akrual, pembulatan, carry-forward/expiry, jenis pekerjaan, masa kerja minimum dan departemen opsional. Versi yang sudah digunakan tidak boleh diubah secara retroaktif. |
| LEAVE-08 | Penugasan kebijakan | Admin menugaskan satu kebijakan per karyawan/jenis pada periode efektif; rentang tidak boleh overlap dan pengajuan yang mengurangi saldo harus berada dalam batas kebijakan serta penugasan. |
| LEAVE-09 | Akrual & carry-forward | Admin menjalankan akrual bulanan pro-rata atau entitlement tahunan sesuai aturan kebijakan, carry-forward maksimum dan expiry; retry identik idempotent, konfigurasi konflik ditolak. |
| LEAVE-10 | Saldo dan debit | Untuk jenis yang mengurangi saldo, saldo cukup divalidasi saat request dan dikunci/debit hanya pada persetujuan akhir HR; hitung hari kerja Senin–Jumat, gunakan alokasi FEFO, dan jangan mengubah payroll. |
| LEAVE-11 | Koreksi & audit saldo | Opening balance/penyesuaian/reversal/expiry dicatat sebagai ledger append-only dengan idempotency dan alokasi terhubung; tidak ada edit atau hard-delete transaksi saldo. |
| LEAVE-12 | Isolasi data | Employee aktif hanya membaca saldo/ledger sendiri; employee inactive tidak membaca assignment, ledger, allocation atau reversal langsung lewat Data API. Admin mengakses semua sesuai grant; manager tidak mendapat akses ke ledger. |

State machine: `pending/manager -> pending/hr -> approved | rejected`, atau `pending/manager -> pending/returned -> resubmitted`; tanpa atasan permohonan langsung ke HR. Keputusan manager `returned` mewajibkan catatan dan employee mengirim ulang; snapshot manager tetap sama. Admin dapat mengeskalasi antrean manager ke HR melalui RPC bila diperlukan. Status terminal (`approved`, `rejected`, `cancelled`) tidak dapat diubah. Akrual saldo adalah saldo cuti, bukan pemotongan payroll; payroll tidak berubah otomatis karena izin, saldo cuti, keterlambatan atau alpa. Approved leave memblokir check-in pada tanggal yang tercakup. Pending (termasuk `returned`) tidak memblokir check-in; approval selanjutnya harus gagal jika sudah ada absensi. Hari Sabtu/Minggu dalam rentang tidak dihitung sebagai hari izin. Gunakan lock transaksi per employee (`att_leave:{employee_id}`) dan lock periode payroll untuk menyelaraskan approval, attendance, dan payroll final. Bucket `leave-evidence` privat; manajer yang ditugaskan hanya mengakses bukti permohonan terkait. Tidak meminta data medis asli.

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

Baseline awal 12 tabel aplikasi bertambah menjadi 20 tabel setelah HRIS 2.0: satu tabel log approval dari migration 0006 dan tujuh tabel kebijakan/saldo dari migration 0007. Supabase `auth.users` dan `storage.objects` merupakan tabel platform, bukan tabel aplikasi. Gunakan migration SQL berurutan, UUID PK default `gen_random_uuid()` kecuali PK komposit; FK dengan `restrict` untuk data historis; `created_at`/`updated_at` timestamptz default server sesuai kebutuhan. Enum dapat dibuat sebagai PostgreSQL enum atau CHECK yang konsisten. Nama di bawah merupakan kontrak; jangan membuat tabel paralel tanpa alasan. `?` berarti nullable.

| Tabel | Kolom utama | Constraint / catatan |
|---|---|---|
| `profiles` | id UUID PK/FK auth.users, role, created_at | role admin/employee; default employee; hanya provisioning terpercaya dapat mengubah role |
| `departments` | id, code, name, is_active | code unique, name nonempty; nonaktif bukan delete |
| `employees` | id, profile_id?, employee_code, full_name, department_id, manager_id?, position, hire_date, end_date?, employment_type, status, phone?, address?, birth_date?, emergency_contact?, nik_demo? | unique profile_id dan employee_code; end_date >= hire_date; active/inactive; permanent/contract/intern; manager aktif/tertaut, hierarki manager anti-siklus |
| `office_locations` | id, name, latitude, longitude, radius_m, work_start, work_end, late_grace_minutes, is_active | satu row aktif/singleton; valid range; start < end, grace dalam batas; timezone fixed WITA |
| `attendances` | id, employee_id, work_date, office_id, department_id, check_in_at, check_out_at?, in_photo_path, out_photo_path?, in_lat, in_lng, in_accuracy_m, in_distance_m, out_lat?, out_lng?, out_accuracy_m?, out_distance_m?, in_office_lat, in_office_lng, in_radius_m, out_office_lat?, out_office_lng?, out_radius_m?, scheduled_start, scheduled_end, grace_minutes, late_minutes | unique employee_id+work_date; checkout >= checkin; photo paths unique per event; snapshot jadwal; bukti immutable |
| `leave_requests` | id, employee_id, leave_type, leave_type_id?, policy_id?, employee_leave_policy_id?, deducted_working_days?, start_date, end_date, reason, evidence_path?, status, assigned_manager_id?, approval_stage, manager_reviewed_by?, manager_reviewed_at?, manager_note?, reviewed_by?, reviewed_at?, review_note?, created_at | pending (manager/hr/returned) atau terminal (approved/rejected/cancelled + completed); snapshot manager/kebijakan, rentang dan saldo divalidasi transaksi |
| `leave_approval_logs` | id, leave_request_id, actor_profile_id, actor_role_label, action, note?, created_at | append-only audit riwayat keputusan izin; ON DELETE RESTRICT; immutable trigger |
| `employee_documents` | id, employee_id, document_type, version, storage_path, mime_type, size_bytes, status, reviewed_by?, reviewed_at?, review_note?, created_at | unique employee_id+type+version dan storage_path; pending/verified/rejected; immutable path |
| `salary_components` | id, employee_id, effective_from, base_salary, fixed_allowance, meal_rate | unique employee_id+effective_from; effective_from hari pertama bulan; nonnegative integer IDR |
| `payroll_periods` | id, period_start, period_end, status, finalized_by?, finalized_at? | unique period_start; bulan kalender; draft/finalized |
| `payroll_records` | id, period_id, employee_id, employee_code_snapshot, name_snapshot, department_id, department_name_snapshot, base_salary, fixed_allowance, meal_rate, present_days, meal_total, overtime, bonus, deduction, gross, net, payment_status, paid_at? | unique period_id+employee_id; formula dan nonnegative constraints; unpaid/paid; immutable setelah final kecuali payment status |
| `attendance_daily_facts` | employee_id, work_date, department_id, status, leave_type?, is_late, late_minutes, is_incomplete, refreshed_at | PK employee_id+work_date; status present/leave/absent/pending; admin-only |
| `etl_runs` | id, run_type, range_start?, range_end?, started_by, started_at, finished_at?, status, rows_read, rows_written, rows_rejected, error_summary? | import_employees/attendance_facts; success/failed; admin-only; no raw PII |
| `leave_types` | id, code, name, description?, is_paid, deducts_balance, requires_evidence, evidence_required_after_days?, max_days_per_request, is_system, is_active | kode unik; jenis sistem tidak dapat dihapus; makna `deducts_balance` immutable setelah direferensikan |
| `leave_policies` | id, policy_code, version, leave_type_id, name, effective_from, effective_to?, annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end, rounding_mode, carry-forward settings, is_active | kode+versi; tanggal berlaku dan aturan akrual konsisten; versi terpakai tidak boleh diubah retroaktif |
| `leave_policy_eligibilities` | id, policy_id, employment_types, min_tenure_months, department_id? | Syarat kelayakan per versi kebijakan; department null berarti tidak dibatasi |
| `employee_leave_policies` | id, employee_id, leave_type_id, policy_id, effective_from, effective_to? | Penugasan efektif; rentang untuk pasangan employee/jenis cuti tidak boleh overlap |
| `leave_balance_ledger` | id, employee_id, leave_type_id, policy_id?, leave_request_id?, source_ledger_id?, entry_type, delta_days, effective_date, expires_at?, period_key?, idempotency_key, payload_hash, note, created_by | Immutable append-only; unique idempotency; grant, accrual, deduction, reversal, adjustment, carry-forward dan expiry |
| `leave_balance_allocations` | id, employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days | Immutable; debit terhubung ke lot kredit dan tidak melebihi saldo/alokasi |
| `leave_balance_allocation_reversals` | id, employee_id, leave_type_id, reversal_ledger_id, original_allocation_id, original_debit_ledger_id, credit_ledger_id, reversed_days | Immutable; reversal hanya mengembalikan alokasi debit yang dirujuk dan tidak melebihinya |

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
    LEAVE_TYPES ||--o{ LEAVE_POLICIES : configures
    LEAVE_POLICIES ||--o{ LEAVE_POLICY_ELIGIBILITIES : defines
    EMPLOYEES ||--o{ EMPLOYEE_LEAVE_POLICIES : assigned
    LEAVE_POLICIES ||--o{ EMPLOYEE_LEAVE_POLICIES : applied
    LEAVE_TYPES ||--o{ EMPLOYEE_LEAVE_POLICIES : assigns
    EMPLOYEES ||--o{ LEAVE_BALANCE_LEDGER : owns
    LEAVE_TYPES ||--o{ LEAVE_BALANCE_LEDGER : accounts
    LEAVE_BALANCE_LEDGER ||--o{ LEAVE_BALANCE_ALLOCATIONS : allocates
    LEAVE_BALANCE_ALLOCATIONS ||--o{ LEAVE_BALANCE_ALLOCATION_REVERSALS : reverses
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
| `manager_review_leave_request` | manager | keputusan pada tahap manager untuk request yang ditugaskan; tervalidasi status/ownership |
| `resubmit_leave_request` | employee | revisi dan pengiriman ulang request milik sendiri yang dikembalikan |
| `review_leave_request`, `admin_escalate_leave_to_hr` | admin | keputusan tahap HR atau eskalasi dengan catatan; return updated status |
| `get_manager_leave_requests`, `get_leave_approval_logs` | manager/employee/admin | antrean manager yang ditugaskan atau linimasa yang diizinkan |
| `admin_upsert_leave_type`, `admin_upsert_leave_policy`, `admin_assign_employee_leave_policy` | admin | definisi jenis, versi kebijakan/eligibility, dan assignment efektif |
| `admin_run_leave_accrual`, `admin_run_leave_carry_forward`, `admin_expire_leave_balances` | admin | jalankan saldo berdasar periode/tahun/kebijakan; operasi idempotent |
| `admin_adjust_leave_balance`, `admin_reverse_leave_deduction`, `admin_attach_leave_policy_snapshot` | admin | koreksi/reversal ledger atau resolusi request legacy melalui fungsi tervalidasi |
| `get_my_leave_balances`, `get_employee_leave_ledger` | employee/admin | ringkasan own-only untuk employee; admin dapat query karyawan untuk administrasi |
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
- Employee aktif hanya SELECT row dirinya dan record terkait; inactive tidak boleh melakukan operasi bisnis atau SELECT assignment/kebijakan saldo/ledger/allocation/reversal sendiri melalui Data API. Admin read/write via fungsi yang diizinkan. Departments/office hanya data minimal bagi employee; jangan membuka master employee lain. Employee tidak membaca salary_components, facts, etl_runs, payroll_periods global; untuk slip, own finalized records beserta metadata periode via own-safe query/RPC.
- Manager tidak menjadi role Auth baru: RLS/RPC membatasi antrean pada `assigned_manager_id` miliknya, audit terkait, dan signed URL bukti yang terkait; tidak ada akses umum ke data HR/bawahan/ledger. Ledger hanya untuk employee aktif pemiliknya dan admin.
- Tiga private buckets: `attendance-photos` (JPEG <=300 KB), `employee-documents` (JPG/PNG/PDF <=1 MB), `leave-evidence` (JPG/PNG/PDF <=1 MB). Path UUID milik user; no public bucket/public URL; no overwrite; upload only prefix sendiri dan akun aktif. Read own or authorized admin; delete employee hanya orphan milik sendiri jika tidak dirujuk DB. Gunakan URL signed pendek setelah authorization. Test direct requests, bukan hanya UI.
- Password ditangani Auth; tidak ada `password` column. Supabase secret/service_role hanya untuk operasi provisioning lokal, tidak di browser/Vite atau Git. `.env.local` di-ignore. Log tanpa token, password, NIK, lokasi mentah, alasan sakit atau isi dokumen.
- Tidak ada telemetry lokasi atau PII ke pihak ketiga. Saat tugas selesai, pemilik proyek menghapus foto/dokumen test dan akun/DB proyek bila tidak diperlukan; export hanya dataset sintetis/hasil aggregate yang aman. Retensi target foto dan dokumen paling lama 30 hari setelah penilaian, dengan persetujuan anggota. Penghapusan proyek/Storage oleh admin teknis, bukan employee UI.

## 7. Information architecture & handoff UI/UX

Tujuan UI/UX: pengguna HR mengelola data di desktop; employee dapat menyelesaikan absensi dari HP dengan sedikit langkah. Gunakan `docs/UI_UX.md` v1.1 sebagai kontrak visual yang telah disetujui; tabel ini adalah arsitektur rute dan tidak mengklaim hasil inspeksi visual atau UAT.

| Route | Role | Isi minimal |
|---|---|---|
| `/login` | public | email, password, show password, error, notice demo |
| `/admin/dashboard` | admin | KPI, tren ringkas, quick actions, stale label |
| `/admin/employees` | admin | list, filter, create/edit, detail, tab departments |
| `/admin/attendance` | admin | tanggal, filter, list, evidence preview |
| `/admin/leaves` | admin | tabs pending/history, approve/reject dialog |
| `/admin/leave-management` | admin | jenis, kebijakan berversi, eligibility/assignment, accrual, carry-forward/expiry, adjustment/reversal, resolusi legacy |
| `/admin/documents` | admin | list, status, preview private, review dialog |
| `/admin/payroll` | admin | salary setup, period list, draft detail, final confirm |
| `/admin/analytics` | admin | filters, charts, drilldown summary, export |
| `/admin/data` | admin | import preview, ETL run, history, export tabs |
| `/admin/settings` | admin | office coordinates, radius, hours, password |
| `/employee/dashboard` | employee | attendance card, leave status, profile progress |
| `/employee/attendance` | employee | location, camera, preview, submit, history tab |
| `/employee/leaves` | employee/manager | form, history, status/linimasa, cancel pending; tab Persetujuan Tim hanya untuk request yang ditugaskan |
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
| T31 | Hierarki atasan dan perubahan manager paralel | Tolak self-manager, manager inactive/unlinked, siklus, dan batas kedalaman; mutasi paralel tidak dapat membuat siklus |
| T32 | Alur izin manager → HR, return/resubmit, reject, eskalasi | Hanya aktor/tahap yang ditugaskan dapat memutuskan; catatan wajib; status dan snapshot manager benar |
| T33 | Audit approval dan bukti izin | Log append-only; employee melihat miliknya, manager hanya request assigned, HR melihat sesuai hak; signed URL tetap privat |
| T34 | Versi kebijakan, eligibility, assignment dan batas tanggal | Versi efektif konsisten; assignment overlap, eligibility gagal, atau request lintas batas ditolak |
| T35 | Akrual, carry-forward, expiry dan retry | Rounding/cutoff/tenure sesuai policy; saldo dan expiry benar; retry idempotent; konflik ditolak |
| T36 | Debit, alokasi FEFO, koreksi dan reversal | Debit hanya saat HR menyetujui; hari kerja dihitung konsisten; saldo tidak negatif; reversal/ledger immutable dan seimbang |
| T37 | Direct RLS untuk employee inactive | Akun inactive yang memiliki assignment, ledger, allocation dan reversal tidak dapat membaca tabel tersebut melalui role `authenticated`; active owner/admin tetap sesuai policy |

**Fixture KPI sederhana:** 2 employee aktif selama 5 hari kerja = 10 expected employee-days. 7 check-in (termasuk 2 late, 1 incomplete), 2 approved leave, 1 absent; seluruh hari sudah berakhir. Expected presence 70%, late rate 2/7 = 28,57%, absent 10%, leave 2 hari, incomplete 1. Semua state eksklusif menjumlah 10. Gunakan fixture ini untuk verifikasi SQL dan UI.

### 10.1 Definition of Done

- Seluruh M01–M09 acceptance criteria WAJIB lulus dan bugs blocker ditutup; jika belum lulus, beri status incomplete dan revisi scope bersama tim, bukan menyatakan berhasil.
- Lima akun sudah tersedia dan login; tidak ada public signup atau role escalation. Data tersimpan di Supabase, private file dan RLS diverifikasi.
- Attendance camera/location diuji pada HP HTTPS di dalam dan luar radius; limitation GPS spoof dicatat.
- Leave bertahap dan saldo/policy cuti lulus SQL/RLS acceptance; payroll tetap simulasi dan tidak berubah otomatis karena leave.
- Payroll final PDF, ETL idempotent, KPI dan CSV berjalan dengan data database.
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

#### Ekstensi HRIS 2.0 yang disetujui

| Paket kerja | Cakupan | Exit criteria |
|---|---|---|
| Task 01–03 | Migration 0006, manager hierarchy, approval dua tahap, resubmit, audit, UI manager/HR | T31–T33, SQL/RLS acceptance dan regresi alur lama |
| Task 04A–04C | Kebijakan cuti berversi, eligibility/assignment, accrual, carry-forward/expiry, immutable ledger dan UI administrasi | T34–T37, SQL acceptance dan integrasi frontend; status tiap task dicatat di `docs/PROGRESS.md` |

Paket HRIS 2.0 tidak mengubah gerbang G1–G6 atau menyatakan release selesai; migration dan SQL acceptance harus diverifikasi pada database development/test terpisah sebelum dianggap siap.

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

**Asumsi/keputusan PM yang masih dapat direvisi:** nama PeopleInsight, satu admin dan empat employee, Bahasa Indonesia, timezone WITA, weekday/jam kerja default, radius dan accuracy threshold, 20 tabel aplikasi setelah HRIS 2.0, payroll bulan selesai dan tanpa prorata, pre-provision akun (bukan signup publik), satu pemilik deployment, serta batas kebijakan cuti yang dikonfigurasi HR. Nama perusahaan fiktif, koordinat uji, deadline dosen, dan kemampuan anggota belum ditentukan. Jangan mengisi hal yang belum diputuskan dengan data pribadi asli.

**Status dokumen:** PRD ini menetapkan scope dan acceptance, bukan bukti fitur/deployment/test. Migration 0006 dilaporkan telah diterapkan oleh tracker proyek; migration 0007, SQL acceptance, deploy, dan UAT hanya dianggap selesai bila bukti terbaru dicatat pada `docs/PROGRESS.md` dan `docs/TEST_REPORT.md`. Lihat `AGENTS.md` untuk batasan kerja dan `docs/UI_UX.md` untuk spesifikasi visual.
