# G9 — Development Environment Readiness (Task 09A)

> **Status:** Persiapan Lingkungan Uji Terisolasi (`TASK 09A` selesai di level audit & persiapan; belum ada eksekusi SQL atau perubahan database produksi).  
> **Lingkungan Host Diperiksa:** Microsoft Windows 11 Home Single Language (x64, Build `26300`), Virtualization Support aktif (*hypervisor detected*).

---

## 1. Hasil Inspeksi Alat Lokal Saat Ini

Pemeriksaan otomatis read-only pada workstation lokal menghasilkan status berikut:

| Komponen | Status | Versi / Bukti Aktual | Keterangan |
|---|---|---|---|
| **Node.js** | `INSTALLED` | `v22.16.0` | Memenuhi syarat Vite 7 & Vitest 3. |
| **npm** | `INSTALLED` | `10.9.2` | Siap menjalankan `lint`, `typecheck`, `test`, `build`. |
| **Git** | `INSTALLED` | `2.49.0.windows.1` | Kontrol versi tersedia. |
| **winget** | `INSTALLED` | `v1.30.320` | Package manager bawaan Windows siap dipakai untuk instalasi manual terpandu. |
| **WSL 2 (Windows Subsystem for Linux)** | `MISSING` | `wsl --status` exit `50` (*not installed*) | Diperlukan oleh Docker Desktop di Windows 11 Home agar container PostgreSQL/Supabase berjalan stabil. |
| **Docker Desktop & Docker CLI** | `MISSING` | `docker` tidak ditemukan; `C:\Program Files\Docker\Docker\Docker Desktop.exe` = `False` | Belum terpasang. Wajib untuk Supabase lokal (`supabase start`). |
| **Supabase CLI (`supabase`)** | `MISSING` | Perintah `supabase` tidak ditemukan di PATH maupun `devDependencies` | Belum terpasang. Diperlukan untuk menjalankan stack Supabase lokal (`db reset`, Auth, Storage, Studio). |
| **PostgreSQL Client (`psql`)** | `MISSING` | Perintah `psql` tidak ditemukan; `C:\Program Files\PostgreSQL` kosong | Diperlukan untuk menjalankan `supabase/tests/*.sql` secara berurutan dan menguji konkurensi multi-sesi. (Alternatif fallback: `docker exec -i supabase_db_... psql` dari container Docker Supabase). |
| **Konfigurasi Repo (`supabase/config.toml`)** | `MISSING` | `Test-Path supabase\config.toml` = `False` | Belum diinisialisasi (`supabase init` belum pernah dijalankan). Harus dibuat secara lokal **setelah** Supabase CLI terpasang sebelum `supabase start`. |

> **Catatan Keamanan:** File `.env.local` **tidak dibaca** dan kredensial produksi tidak pernah dicatat atau diuji.

---

## 2. Evaluasi Opsi Lingkungan Terisolasi Beranggaran Rp0

Karena proyek hanya memiliki **satu database Supabase produksi** dan anggaran infrastruktur wajib **Rp0**, tersedia dua opsi yang dievaluasi:

| Kriteria | Opsi A — Local Supabase (WSL 2 + Docker Desktop + Supabase CLI) | Opsi B — Proyek Supabase Free Terpisah (Cloud Dev) |
|---|---|---|
| **Biaya** | **Rp0** (Docker Desktop Personal gratis untuk individu/pendidikan/proyek non-komersial; Supabase CLI MIT/Apache open-source). | **Rp0** *hanya jika* kuota proyek gratis akun (maksimal 2 proyek aktif per organisasi gratis Supabase) masih tersisa. Tidak dapat diasumsikan tersedia tanpa memeriksa akun pemilik. |
| **Isolasi Keamanan** | **Maksimal (100% lokal `127.0.0.1`).** Tidak terhubung ke internet/kredensial produksi; nol risiko salah eksekusi SQL ke produksi. | **Sedang.** Memerlukan pergantian Project Ref/anon key manual antara dev & produksi; risiko salah target saat menjalankan SQL Editor tetap ada. |
| **Storage & Database Limits** | Terbatas oleh disk & RAM PC lokal saja; tidak terkena batas 500 MB DB / *auto-pause 7 hari* Supabase Free. | Dibatasi 500 MB DB, 1 GB Storage, dan dapat *pause* jika tidak aktif 7 hari. |
| **Dukungan Skema `auth`, `storage`, RLS, `btree_gist`** | **Lengkap.** Stack lokal memuat PostgreSQL + GoTrue (`auth.users`) + Storage API (`storage.buckets`/`objects`) + PostgREST + pgcrypto/btree_gist. | Lengkap, namun tidak memiliki `supabase db reset` cepat dari migrasi lokal tanpa CLI link. |
| **Kesesuaian Uji Migrasi & Konkurensi** | **Sangat Sesuai.** `supabase db reset` menguji bangun bersih `0001`→`0011` berkali-kali secara deterministik, dan dua sesi `psql` paralel ke `127.0.0.1:54322` dapat menguji *advisory lock* secara nyata. | Kurang praktis untuk reset ulang migrasi dari nol dan memerlukan koneksi pooler/direct password DB eksternal. |
| **Kompleksitas Setup Awal** | Menengah (membutuhkan instalasi WSL 2, Docker Desktop, dan Supabase CLI serta ~3–5 GB ruang disk + reboot 1x). | Ringan secara lokal jika kuota proyek gratis tersedia, tetapi lemah untuk otomatisasi reset dan uji konkurensi lokal. |

### Rekomendasi Resmi: **Opsi A (Local Supabase via WSL 2 + Docker Desktop + Supabase CLI)**

Alasan pemilihan Opsi A:
1. Menjamin **pemisahan fisik total** antara database pengujian (`127.0.0.1:54322`) dan database produksi Supabase.
2. Tidak bergantung pada asumsi ketersediaan kuota proyek gratis kedua di akun Supabase pemilik.
3. Mendukung pengujian berulang (`0001` → `0011` dari DB kosong) serta eksekusi seluruh skrip `supabase/tests/*.sql` dengan `BEGIN; ... ROLLBACK;` dan pengujian 2 sesi paralel untuk *advisory lock*.
4. Tetap **Rp0** tanpa biaya cloud tambahan.

*(Catatan fallback jika `psql` host tidak ingin diinstal terpisah: container Docker Supabase menyertakan biner `psql` di dalam container `supabase_db_<project>`, namun pemasangan PostgreSQL Command Line Tools / `psql` di host tetap direkomendasikan agar eksekusi skrip PowerShell di Windows lebih sederhana).*

---

## 3. Kondisi Lingkungan Setelah Setup Pemilik (Tahap Berikutnya)

Setelah pemilik menyelesaikan instalasi manual pada panduan laporan Task 09A:
1. `wsl --status` menunjukkan WSL 2 aktif.
2. `docker info` merespons tanpa error (Docker Desktop berjalan).
3. `supabase --version` merespons versi CLI terbaru.
4. Di dalam repo (pada **Task 09B**, setelah persetujuan pemilik), akan dilakukan:
   - `supabase init` (jika `supabase/config.toml` belum ada, tanpa menimpa `supabase/migrations/` atau `supabase/tests/`).
   - Menjalankan `scripts/dev-db-verify.ps1` untuk validasi lokal penuh (`0001`–`0011` + seluruh skrip uji SQL + regresi aplikasi terhadap DB lokal).
