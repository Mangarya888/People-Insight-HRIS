# PeopleInsight — Outline Deliverable Akademik (PPT, Laporan & Demo)

> **Catatan Kejujuran Data:** Gunakan hanya hasil uji aktual dari `docs/TEST_REPORT.md`. Jangan mencantumkan klaim deployment HTTPS atau UAT HP fisik sebelum benar-benar dijalankan pada langkah pasca-deploy di `docs/DEPLOYMENT.md`.

---

## 1. Kerangka Slide Presentasi (11 Slide)

1. **Slide 1 — Judul:** PeopleInsight: *Integrated HRIS & People Analytics* ("Manage People. Understand Data."), identitas kelompok mahasiswa (5 anggota), nonkomersial.
2. **Slide 2 — Latar Belakang & Masalah (Hipotesis Studi Kasus):** Data karyawan/dokumen tersebar, rekap absensi manual rawan selisih, izin lewat chat, perhitungan gaji manual, dan data HR belum siap dianalisis.
3. **Slide 3 — Solusi & Analisis 5W+1H:** Ringkasan modul M01–M09 (ESS, Dokumen Privat, Smart Attendance, Leave, Simple Payroll, Batch ETL & Analytics).
4. **Slide 4 — Ruang Lingkup & Batasan Sistem:** 1 perusahaan fiktif, 1 kantor, 5 akun terprovision (1 HR/Admin, 4 Employee), Bahasa Indonesia, WITA, IDR integer, data sintetis & `SAMPLE`.
5. **Slide 5 — Arsitektur Teknis (Rp0):** Diagram React/Vite -> Vercel Hobby HTTPS -> Supabase Auth/PostgreSQL/RLS/RPC/Private Storage + Python/Pandas lokal.
6. **Slide 6 — Desain Database & Keamanan (ERD):** 12 tabel aplikasi + 3 bucket privat, RLS pada semua tabel, `SECURITY DEFINER` RPC, tanpa `service_role` di browser.
7. **Slide 7 — Pipeline Data Engineering & KPI:** Pipeline A (Import CSV validasi + tolak duplikat), Pipeline B (ETL idempotent ke `attendance_daily_facts` + audit `etl_runs`), definisi KPI & netralisasi formula CSV.
8. **Slide 8 — Demo Alur Sistem (Live / Video Cadangan):** Urutan demo end-to-end employee HP -> HR desktop.
9. **Slide 9 — Hasil Pengujian Aktual:** Ringkasan hasil Vitest (`29` tests passed), Python/Pandas fixture (`70%` presence / `28,57%` late rate), uji fungsional G1–G5, serta catatan jujur keterbatasan pengujian.
10. **Slide 10 — Analisis Biaya (Rp0) & Keterbatasan Keamanan:** Tabel perbandingan kuota gratis Supabase/Vercel/GitHub; keterbatasan GPS/kamera browser (bukan anti-spoofing/biometrik) dan payroll simulasi akademik.
11. **Slide 11 — Kesimpulan & Saran Pengembangan:** Ringkasan pencapaian & pengembangan masa depan di luar MVP.

---

## 2. Urutan Demo Presentasi yang Disarankan

1. **Login Employee (`/login` -> `/employee/dashboard`):** Tunjukkan proteksi role dan ringkasan profil/dokumen.
2. **ESS & Dokumen (`/employee/profile`):** Edit biodata sintetis + unggah dokumen berlabel `SAMPLE`.
3. **Smart Attendance (`/employee/attendance`):** Tunjukkan validasi lokasi (radius & akurasi GPS) -> kamera depan -> check-in waktu server WITA.
4. **Leave Management (`/employee/leaves` -> `/admin/leaves`):** Employee ajukan izin tanggal berikutnya -> HR meninjau dan menyetujui/menolak.
5. **HR Review (`/admin/attendance` & `/admin/documents`):** Tunjukkan preview bukti privat via signed URL singkat (60 detik) dan verifikasi dokumen.
6. **Payroll Simulasi (`/admin/payroll` -> `/employee/payroll`):** Tunjukkan data historis November 2026 (`seed_historical_demo.sql`), generate/review/finalisasi, dan unduh slip PDF berlabel `SIMULASI`.
7. **Data Engineering & Analytics (`/admin/data` & `/admin/analytics`):** Jalankan `Import CSV` fixture, jalankan `Refresh analytics` (ETL), tunjukkan `FreshnessBanner`, grafik Recharts, toggle tabel, dan ekspor CSV aman.

---

## 3. Kerangka Laporan Akhir Akademik

- **Bab 1 Pendahuluan:** Latar belakang, rumusan masalah, tujuan, ruang lingkup & batasan Rp0.
- **Bab 2 Landasan Konsep:** HRIS, Employee Self-Service, RLS & keamanan web, Data Engineering (ETL batch & fact table), dan 5W+1H.
- **Bab 3 Perancangan Sistem:** Arsitektur Rp0, ERD 12 tabel, matriks akses, desain antarmuka Forest Green & Warm Ivory (`UI_UX.md`).
- **Bab 4 Implementasi:** Tahapan G0–G6, migrasi PostgreSQL/RPC, modul frontend, dan skrip Python/Pandas lokal.
- **Bab 5 Pengujian & Evaluasi:** Hasil uji aktual dari `docs/TEST_REPORT.md` (unit test, RLS, ETL, payroll, dan UAT).
- **Bab 6 Analisis Biaya, Limitasi & Penutup:** Rincian biaya Rp0, batasan GPS/simulasi payroll/Supabase Free pausing, kesimpulan, serta lampiran screenshot sintetis bebas PII.
