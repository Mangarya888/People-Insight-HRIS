# Buku Panduan Pengguna (Manual Book) — PeopleInsight HRIS 2.0 (`v2.0-rc2`)

> **Untuk siapa panduan ini?**  
> Panduan langkah-demi-langkah berbahasa sederhana bagi **Karyawan**, **Atasan / Approver**, maupun **HR / Admin** untuk mengoperasikan **PeopleInsight HRIS 2.0** dengan nyaman di HP maupun laptop — bahkan jika Anda baru pertama kali menggunakan sistem HRIS.

---

## 1. Memulai: Login, Keamanan Akun & Indikator Penting

1. Buka aplikasi **PeopleInsight** melalui browser di HP atau komputer Anda.
2. Masukkan **Email** dan **Kata sandi** yang diberikan oleh tim HR/pengelola sistem, lalu klik **Masuk**.
   - *Catatan Keamanan:* Pendaftaran akun publik sengaja dimatikan. Akun hanya dibuat dan ditautkan oleh HR yang berwenang.
3. Setelah masuk, sistem mengarahkan Anda secara otomatis sesuai peran:
   - **Karyawan / Atasan ESS** → **Beranda Karyawan** (`/employee/dashboard`).
   - **HR / Admin / Finance Approver** → **Ringkasan SDM** (`/admin/dashboard`).
4. **Mengenal 3 Indikator di Bagian Atas Layar (Admin/Operasional):**
   - **Company Switcher (Pemilih Perusahaan):** Bila akun Anda memiliki akses ke lebih dari satu entitas (misalnya `PI-HQ · IDR` dan `PI-SG · SGD`), gunakan daftar pilih di kanan atas untuk berpindah perusahaan. Zona waktu (`Asia/Makassar` / `Asia/Singapore`) dan mata uang otomatis menyesuaikan tanpa mencampur data antarperusahaan.
   - **Lonceng Notifikasi:** Menampilkan pemberitahuan persetujuan baru yang langsung diperbarui secara otomatis.
   - **Lencana Hijau `Live`:** Menandakan halaman sedang tersambung ke **Supabase Realtime** — data absensi, koreksi, dan izin terbaru dari karyawan akan muncul otomatis di layar tanpa perlu menekan tombol *Refresh* browser.
5. **Mengganti Kata Sandi & Keluar:** Buka menu **Pengaturan** (`Pengaturan Kantor` pada Admin) untuk memperbarui kata sandi (minimal 8 karakter), atau klik tombol **Keluar** saat selesai bekerja.

---

## 2. Panduan untuk Karyawan & Atasan (Ramah HP / Mobile-First)

Pada layar HP, 4 menu utama selalu tersedia di **bilah navigasi bawah**: **Beranda**, **Absensi**, **Izin**, dan **Profil** (menu lengkap termasuk **Persetujuan Tim**, **Koreksi Absen**, **Lembur**, dan **Gaji & Slip** dapat dibuka dari tombol menu kiri atas atau **Aksi Cepat**).

### A. Menggunakan Blok "Aksi Cepat" di Beranda (`/employee/dashboard`)
Begitu masuk ke **Beranda**, Anda langsung melihat 4 tombol **Aksi Cepat** 1-klik:
1. **Absen Hari Ini** — langsung menuju pengecekan lokasi GPS & kamera check-in/check-out.
2. **Ajukan Izin/Cuti** — membuat permohonan izin, sakit, atau cuti tahunan.
3. **Lihat Slip Gaji** — melihat rincian gaji bulan final & mengunduh PDF.
4. **Profil & Dokumen** — memperbarui biodata dan mengunggah berkas contoh (`SAMPLE`).

> **Jika muncul pesan *"Akun Anda belum tertaut ke data master karyawan. Hubungi HR."*:**  
> Artinya akun login Anda sudah aktif, tetapi tim HR belum menghubungkan email Anda ke nomor induk karyawan (mis. `PI-001`). Hubungi HR untuk menautkan akun di menu **Karyawan** — halaman Profil dan Gaji Anda tetap aman dibuka tanpa error.

### B. Melakukan Absensi GPS & Koreksi Absensi (`/employee/attendance`)
1. Buka **Absensi** → tab **Absen hari ini**.
2. Klik **Periksa lokasi** dan izinkan akses GPS browser:
   - Pastikan Anda berada di dalam **radius kantor** dan akurasi GPS tidak melebihi **50 meter** (aktifkan GPS akurasi tinggi atau berdiri di dekat area terbuka).
3. Klik **Buka kamera** → **Ambil foto** → **Konfirmasi absen masuk** (dan ulangi untuk **absen pulang** setelah jam kerja selesai, termasuk mendukung shift malam lintas hari).
4. **Lupa absen atau salah jam?** Buka menu **Koreksi absen** (`/employee/attendance-corrections`), pilih tanggal kerja, isi jam usulan beserta alasan, lalu kirim untuk ditinjau Atasan dan HR.

### C. Mengajukan Izin, Cuti & Lembur (`/employee/leaves` & `/employee/overtime`)
1. Buka **Izin**:
   - Cek sisa kuota cuti Anda terlebih dahulu di tab **Saldo Cuti**.
   - Pada tab **Ajukan izin**, pilih jenis izin/cuti, rentang tanggal (mengikuti zona waktu perusahaan aktif), alasan (5–500 karakter), dan unggah bukti pendukung jika diwajibkan (format JPG/PNG/PDF maks. 1 MB).
2. Untuk pengajuan lembur di luar jam kerja reguler, buka menu **Lembur** (`/employee/overtime`), pilih tanggal kerja, jam mulai/selesai lembur, serta uraian tugas.

### D. Menyetujui Pengajuan Anggota Tim / Delegasi (`/employee/approvals`)
Jika Anda adalah **Atasan Langsung** atau ditunjuk sebagai **Penerima Delegasi Sementara**:
1. Buka menu **Persetujuan tim** (`/employee/approvals`).
2. Jika Anda sedang menerima pelimpahan wewenang dari atasan lain yang sedang cuti/dinas, lencana **Delegasi Persetujuan Aktif** akan tampil otomatis.
3. Tinjau detail pengajuan bawahan lalu pilih **Setujui**, **Kembalikan untuk Revisi**, atau **Tolak** (wajib menyertakan catatan alasan yang jelas). *Demi tata kelola, sistem otomatis menolak persetujuan atas pengajuan milik diri sendiri.*

### E. Melihat & Mengunduh Slip Gaji PDF v2 (`/employee/payroll`)
1. Buka **Gaji & slip** (melalui tombol **Lihat Slip Gaji** di Beranda atau menu samping).
2. Pilih periode bulan yang telah berstatus **Final**.
3. Layar akan menampilkan rincian **Gaji Pokok**, **Tunjangan**, **Uang Makan**, **Lembur**, serta kotak **Rincian Prorata & Statutory Simulasi** (`PPh 21 TER & BPJS` untuk entitas Indonesia atau `SG Statutory Sim` untuk Singapura).
4. Klik **Pratinjau PDF** untuk melihat tampilan dokumen di layar, atau **Unduh slip PDF** untuk menyimpan slip berlabel `SIMULASI — BUKAN DOKUMEN PAJAK/BANK RIIL`.

---

## 3. Panduan untuk HR, Admin & Finance Approver (Desktop-First)

Menu samping (sidebar) Admin dikelompokkan ke dalam **5 kategori berbahasa sederhana** (sistem otomatis menyembunyikan menu maupun kategori yang berada di luar hak akses peran Anda):
1. **Utama:** `Ringkasan SDM`, `Analitik & Laporan`, `Analitik Tenaga Kerja`, `Dashboard Grup`
2. **Karyawan & Organisasi:** `Karyawan`, `Dokumen`, `Struktur Organisasi`, `Perusahaan`
3. **Kehadiran & Cuti:** `Absensi`, `Koreksi Absensi`, `Shift & Jadwal`, `Izin & Cuti`, `Kebijakan Cuti`, `Lembur`
4. **Penggajian:** `Payroll & Pajak`
5. **Sistem & Pengaturan:** `Alur Persetujuan`, `Monitoring Approval`, `Hak Akses`, `Integrasi & Reliabilitas`, `Manajemen Data`, `Pengaturan Kantor`

### A. Mengikuti "Panduan Mulai Cepat HR" (4 Langkah Penyiapan Awal)
Pada halaman **Ringkasan SDM** (`/admin/dashboard`), ikuti kartu **Panduan Mulai Cepat HR** (dapat disembunyikan kapan saja dan dibuka kembali lewat tombol **Panduan mulai cepat**):
1. **Langkah 1 — Lokasi & Jam Kerja (`/admin/settings`):** Isi nama kantor, titik koordinat GPS (bisa klik *Gunakan lokasi perangkat saat ini*), radius (`50–500 m`), serta jam masuk & pulang standar sesuai zona waktu perusahaan.
2. **Langkah 2 — Karyawan & Akun (`/admin/employees`):** Buat departemen terlebih dahulu di tab **Departemen**, lalu tambahkan data karyawan (`PI-001`, dst.) dan **tautkan akun login** agar karyawan dapat menggunakan fitur mandiri. Panel detail karyawan di sisi kanan juga menampilkan riwayat kontrak efektif dan undangan.
3. **Langkah 3 — Komponen & Pajak (`/admin/payroll` → tab `Komponen gaji`):** Masukkan gaji pokok, tunjangan tetap, dan uang makan harian untuk setiap karyawan aktif, serta periksa tabel profil pajak/PTKP sintetis.
4. **Langkah 4 — Payroll & Analitik (`/admin/payroll` & `/admin/analytics`):** Jalankan penggajian bulanan dan pantau grafik SDM.

### B. Mengelola Shift, Jadwal Kerja & Kehadiran (`Kehadiran & Cuti`)
- **Shift & Jadwal (`/admin/workforce-scheduling`):** Buat template shift (termasuk mendukung **Shift Malam / Overnight** lintas tengah malam, mis. `22:00–06:00`) dan tetapkan jadwal karyawan per tanggal. Sistem memiliki proteksi versi (*optimistic lock*) agar dua admin tidak saling menimpa jadwal secara tidak sengaja.
- **Absensi & Koreksi (`/admin/attendance` & `/admin/attendance-corrections`):** Pantau kehadiran harian secara *real-time* (lencana `Live`), periksa foto bukti privat via tautan sementara, dan setujui/kembalikan pengajuan koreksi jam absen karyawan.
- **Kebijakan Cuti & Izin (`/admin/leave-management` & `/admin/leaves`):** Atur jenis cuti, kuota kebijakan, penugasan karyawan, proses *accrual* saldo, dan keputusan akhir izin/cuti.

### C. Memproses Penggajian 4-Langkah, Pajak & Off-Cycle (`Payroll & Pajak`)
Pada halaman **Payroll** (`/admin/payroll`), ikuti **Bilah Alur 4 Langkah** di bagian atas:
1. **1. Komponen & Pajak:** Pastikan seluruh karyawan aktif sudah memiliki komponen gaji di tab `Komponen gaji`.
2. **2. Generate Draft:** Pada tab `Periode payroll`, pilih bulan kalender yang sudah selesai lalu klik **Generate draft payroll**.
3. **3. Hitung PPh 21 TER & BPJS:** Klik tombol **Hitung Prorata & Statutory** agar sistem menghitung faktor prorata masa kontrak aktif beserta potongan simulasi **PPh 21 TER + BPJS Kesehatan/TK** (`PI-HQ` IDR) atau **SG Statutory Sim** (`PI-SG` SGD).
4. **4. Finalisasi & Slip PDF:** Ajukan ke persetujuan Finance (**Ajukan persetujuan**), lalu pejabat berwenang menekan **Finalisasi periode** untuk mengunci angka secara permanen dan menerbitkan slip gaji PDF v2 ke akun karyawan.

**Fitur Lanjutan pada Halaman Payroll:**
- **Tab `Off-Cycle`:** Hitung pembayaran di luar gaji bulanan, yaitu **THR Proporsional** otomatis sesuai masa kerja maupun **Final Settlement** bagi karyawan yang telah diproses *offboarding*.
- **Tab `Revisi Terkontrol` (Aturan Anti Self-Approval / SoD):** Karena periode payroll yang sudah `Final` tidak boleh diubah langsung, gunakan tab ini untuk mencatat selisih koreksi susulan (*append-only*). **Penting:** Orang yang membuat revisi **tidak boleh** menyetujui revisinya sendiri — minta rekan approver berbeda (mis. Finance Approver) untuk menekan **Setujui & Finalisasi (SoD)**.
- **Tab `Bank Batch CSV`:** Menghasilkan file CSV daftar transfer berlabel `SIMULATION_ONLY` dengan sidik jari `SHA-256` dari sumber payroll yang sudah `Final` (murni simulasi rekonsiliasi, **tidak pernah** mengirim uang ke bank).

### D. Mengatur Alur Persetujuan, Hak Akses & Delegasi (`Sistem & Pengaturan`)
- **Alur Persetujuan (`/admin/approval-workflows`):** Susun langkah persetujuan berurutan/paralel, batas waktu respons (SLA jam), dan centang **Izinkan Delegasi** bila wewenang boleh dilimpahkan sementara.
- **Monitoring Approval (`/admin/approval-monitoring`):** Pantau seluruh antrean persetujuan lintas departemen, deteksi keterlambatan SLA, dan lakukan eskalasi bila diperlukan.
- **Hak Akses (`/admin/access-control`):** Kelola peran RBAC bertingkat serta buat **Delegasi Persetujuan** berbatas tanggal mulai/berakhir saat seorang manajer sedang cuti.

### E. Konsol Integrasi, Audit Reliabilitas & Manajemen Data
- **Integrasi & Reliabilitas (`/admin/integrations`):**
  - Klik **Jalankan Audit Reliabilitas** kapan saja untuk memverifikasi kesehatan keamanan database (`HEALTHY`: `100%` RLS, `100%` `SECURITY DEFINER`, bucket privat, dan status antrean).
  - Pantau antrean event di tab **Outbox & Dead-Letter** (gunakan **Replay Dead-Letter** dengan alasan minimal 5 karakter untuk mengirim ulang event yang gagal setelah koneksi tujuan pulih).
  - Kelola **Webhook Endpoints** (dilindungi dari alamat internal/SSRF) dan **API Keys Sintetis** (kunci hanya tampil satu kali saat diterbitkan dan dapat dicabut 1-klik kapan saja).
- **Manajemen Data (`/admin/data`):** Impor data karyawan via template CSV tervalidasi, jalankan **Incremental / Full Refresh ETL** ke tabel fakta analitik, dan unduh 11 jenis laporan SDM dalam format **CSV, XLSX, atau PDF**.

---

## 4. Kamus Pesan Bantuan Umum (Jika Menemui Peringatan)

| Situasi / Kode | Arti dalam Bahasa Sederhana & Solusi Cepat |
|---|---|
| **Di luar radius kantor (`OUTSIDE_RADIUS`)** | Posisi GPS perangkat Anda masih berada di luar jarak kantor yang ditetapkan HR. Dekati area kantor atau perbarui titik GPS di ruang terbuka. |
| **Pemisahan tugas (`SOD_VIOLATION` / Self-Approval)** | Demi keamanan audit, pembuat pengajuan atau revisi payroll tidak boleh menyetujui miliknya sendiri. Minta atasan atau Finance Approver berbeda untuk menyetujui. |
| **Periode terkunci / final (`PERIOD_LOCKED` / `PERIOD_FINALIZED`)** | Periode absensi atau payroll tersebut sudah ditutup permanen agar laporan tidak berubah. Gunakan **Koreksi Absensi** atau tab **Revisi Terkontrol**. |
| **Perusahaan berbeda (`CROSS_COMPANY_FORBIDDEN`)** | Data yang diakses milik entitas perusahaan lain. Periksa pilihan perusahaan aktif pada **Company Switcher** di kanan atas layar. |
| **Menggunakan Approval Engine (`USE_APPROVAL_ENGINE`)** | Perusahaan mengaktifkan persetujuan berjenjang. Proses persetujuan melalui menu **Persetujuan Tim** atau **Monitoring Approval**. |
| **API Key dicabut (`KEY_REVOKED`)** | Kunci integrasi tersebut sudah dinonaktifkan. Buat kunci sintetis baru di menu **Integrasi & Reliabilitas** → tab **API Keys Sintetis**. |
