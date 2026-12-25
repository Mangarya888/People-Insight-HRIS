# Buku Panduan Pengguna (Manual Book) — PeopleInsight

> **Untuk siapa buku ini?**  
> Panduan ringkas dan mudah diikuti bagi **Karyawan** maupun **HR/Admin** untuk menggunakan aplikasi web **PeopleInsight**.

---

## 1. Memulai: Login & Mengamankan Akun

1. Buka alamat website PeopleInsight di browser HP atau laptop Anda.
2. Masukkan **Email** dan **Kata sandi** yang diberikan oleh pengelola proyek/HR, lalu klik **Masuk**.
   - *Catatan:* Aplikasi ini tidak memiliki tombol daftar akun sendiri (pendaftaran publik dimatikan demi keamanan).
3. Setelah masuk, Anda otomatis diarahkan sesuai peran:
   - **Karyawan** -> masuk ke **Beranda** (`/employee/dashboard`).
   - **HR / Admin** -> masuk ke **Ringkasan SDM** (`/admin/dashboard`).
4. **Mengganti Kata Sandi:** Buka menu **Pengaturan**, masukkan kata sandi baru (minimal 8 karakter), lalu klik **Simpan kata sandi**.
5. **Keluar:** Klik tombol **Keluar** di pojok kanan atas atau di bagian bawah menu samping.

---

## 2. Panduan untuk Karyawan (Mobile & Desktop)

Menu utama karyawan berada di **bilah bawah layar (HP)** atau **menu samping kiri (laptop)**: **Beranda**, **Absensi**, **Izin**, **Profil**, serta akses ke **Gaji & slip** dan **Pengaturan**.

### A. Mengisi Profil & Mengunggah Dokumen (`Profil`)
1. Buka menu **Profil** -> tab **Data diri**.
2. Lengkapi 6 data pribadi simulasi (Nama, Nomor telepon, Alamat, Tanggal lahir, Kontak darurat, NIK demo 16 digit) lalu klik **Simpan perubahan**.
3. Pindah ke tab **Dokumen**:
   - Pilih jenis dokumen (**KTP SAMPLE**, **CV**, **Ijazah**, atau **NPWP SAMPLE**).
   - *Penting:* Gunakan dokumen contoh bertanda **SAMPLE** saja (maksimal **1 MB**, format JPG/PNG/PDF).
   - Klik **Unggah versi baru**. Status awal dokumen adalah **Menunggu verifikasi**. Jika ditolak HR, unggah ulang versi baru tanpa menimpa riwayat lama.

### B. Melakukan Absensi Harian (`Absensi`)
> **Tips:** Absensi hanya tersedia pada hari kerja **Senin–Jumat** (waktu WITA) dan tidak bisa dilakukan jika Anda memiliki izin yang sudah disetujui pada hari tersebut.

1. Buka menu **Absensi** -> tab **Absen hari ini**.
2. Klik **Periksa lokasi** dan izinkan akses lokasi (GPS) di browser Anda.
   - Pastikan Anda berada di dalam **radius kantor** dan akurasi GPS memenuhi batas maksimal **50 meter** (disarankan memakai HP di dekat jendela/area terbuka).
3. Jika lokasi valid, klik **Buka kamera** -> izinkan kamera -> klik **Ambil foto**.
4. Periksa hasil foto di layar pratinjau, lalu klik **Konfirmasi absen masuk** (atau **Konfirmasi absen pulang** saat pulang).
5. Untuk melihat catatan absensi Anda, buka tab **Riwayat**.

### C. Mengajukan Izin / Cuti (`Izin`)
1. Buka menu **Izin** -> tab **Ajukan izin**.
2. Pilih jenis (**Izin pribadi**, **Sakit**, atau **Cuti tahunan**), tanggal mulai & selesai (minimal hari ini, maksimal 30 hari kalender, harus mencakup hari kerja), serta tulis alasan (5–500 karakter).
3. Lampirkan bukti pendukung jika ada (opsional, maks 1 MB), lalu klik **Ajukan izin**.
4. Cek status pengajuan di tab **Riwayat**. Selama status masih **Menunggu**, Anda dapat menekan **Batalkan**.

### D. Melihat & Mengunduh Slip Gaji (`Gaji & slip`)
1. Buka menu **Gaji & slip** (dari Beranda atau menu samping).
2. Pilih bulan payroll yang sudah **Final**, lihat rincian gaji bersih (simulasi), lalu klik **Unduh slip PDF** untuk menyimpan file PDF berlabel **SIMULASI**.

---

## 3. Panduan untuk HR / Admin (Desktop-First)

### A. Mengatur Lokasi Kantor & Jam Kerja (`Pengaturan`)
1. Buka menu **Pengaturan**.
2. Isi **Nama kantor**, lalu klik **Gunakan lokasi perangkat saat ini** (atau isi Latitude & Longitude secara manual).
3. Atur **Radius** (`50–500` meter), **Jam masuk** & **Jam pulang** (gunakan pemilih **24 jam**, misalnya `08:00` dan `17:00`), serta **Toleransi terlambat** (`0–60` menit).
4. Klik **Simpan lokasi kantor**. Perubahan berlaku untuk absensi berikutnya.

### B. Mengelola Karyawan & Departemen (`Karyawan`)
1. Buka menu **Karyawan**:
   - Tab **Karyawan**: klik **Tambah karyawan** untuk membuat master baru, atau klik ikon **Edit** untuk menautkan akun login yang sudah diprovision. Gunakan kotak pencarian & filter untuk menyaring daftar.
   - Tab **Departemen**: tambah atau ubah status aktif departemen.
2. Untuk menonaktifkan karyawan, buka **Detail** -> klik **Nonaktifkan**. Data histori tetap aman tersimpan.

### C. Memeriksa Dokumen, Izin & Absensi Harian
- **Dokumen (`/admin/documents`):** Klik **Tinjau** untuk melihat file privat, lalu pilih **Verifikasi** atau **Tolak** (wajib mengisi alasan penolakan).
- **Pengajuan izin (`/admin/leaves`):** Pada tab **Menunggu**, klik **Detail** untuk melihat alasan/lampiran, lalu klik **Setujui** atau **Tolak**.
- **Absensi (`/admin/attendance`):** Pilih tanggal untuk melihat jam masuk/pulang, keterlambatan, dan klik **Bukti** untuk melihat foto check-in/out privat.

### D. Memproses Payroll Simulasi (`Payroll`)
1. Buka **Payroll** -> tab **Komponen gaji**: atur gaji pokok, tunjangan tetap, dan rate uang makan per hari hadir untuk setiap karyawan aktif.
2. Pindah ke tab **Periode payroll**: pilih bulan kalender yang sudah selesai (WITA), lalu klik **Generate draft payroll**.
3. Klik baris karyawan untuk menyesuaikan **Lembur**, **Bonus**, atau **Potongan** jika ada, lalu klik **Simpan penyesuaian**.
4. Jika semua sudah sesuai, klik **Finalisasi periode** (nilai terkunci dan slip tampil di akun karyawan). Anda juga dapat menandai status **Dibayar (simulasi)**.

### E. Mengolah Data & Membaca Analitik (`Manajemen data` & `Analitik`)
1. **Impor Massal (`Manajemen data` -> tab `Import CSV`):** Unduh template CSV, unggah file CSV Anda, periksa pratinjau valid/ditolak, lalu klik **Impor baris valid**.
2. **Menjalankan ETL (`Manajemen data` -> tab `Pipeline ETL` atau tombol `Perbarui analitik`):** Pilih rentang tanggal (maks 366 hari) dan klik **Jalankan ETL** untuk memperbarui tabel fakta harian.
3. **Melihat Grafik (`Analitik`):** Filter rentang tanggal atau departemen untuk melihat KPI, grafik kehadiran, dan payroll bulanan. Klik **Lihat tabel** pada grafik jika ingin membaca angka dalam bentuk tabel, atau **Ekspor CSV** untuk mengunduh laporan.
4. **Mengunduh Laporan (`Manajemen data` -> tab `Laporan CSV`):** Unduh laporan master karyawan, ringkasan absensi, ringkasan izin, atau payroll final dalam format CSV yang aman.
