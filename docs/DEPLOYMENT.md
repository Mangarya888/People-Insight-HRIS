# PeopleInsight — Deployment & Operations Runbook (Rp0)

> **Biaya Target:** Rp0 (Supabase Free + Vercel Hobby + GitHub Free)  
> **Prasyarat:** Satu anggota menjadi pemilik personal repository GitHub dan project Vercel Hobby.

---

## 1. Checklist Supabase Free (Database, Auth, Storage)

1. Pastikan project memakai plan **Free** tanpa add-on berbayar.
2. **Authentication Settings:**
   - Nonaktifkan *Allow new users to sign up* (public registration dimatikan).
   - Tambahkan **Site URL** dan **Redirect URLs** (`http://localhost:5173/**` serta `https://<nama-project>.vercel.app/**`).
3. **Migrations:**
   - Jalankan migration `0001` sampai `0007` berurutan pada project development/test yang benar; pastikan migration yang sudah diterapkan tidak dijalankan ulang secara manual.
   - Jalankan `supabase/tests/g6_manager_leave_acceptance.sql` dan `supabase/tests/g7_leave_policy_acceptance.sql` pada database development/test terpisah. Jangan jalankan acceptance scripts yang menulis data pada production.
   - Verifikasi seluruh 20 tabel aplikasi memiliki **RLS Enabled** dan 3 bucket (`employee-documents`, `attendance-photos`, `leave-evidence`) berstatus **Private** (`public = false`).
4. **Provisioning 5 Akun Demo:**
   - 1 akun `admin` + 4 akun `employee` diprovision oleh pemilik proyek dan ditautkan ke `employees` melalui `/admin/employees`.
5. **Pemantauan Paused Project:**
   - Supabase Free dapat menjeda project setelah ~7 hari tidak aktif. Periksa status dashboard Supabase **H-1 sebelum presentasi/demo**. Jangan memasang cron/ping otomatis untuk menghindari pelanggaran kebijakan free tier.

---

## 2. Deployment Vercel Hobby (HTTPS)

1. Push seluruh perubahan ke repository GitHub **personal milik pemilik deployment** (Vercel Hobby tidak mendukung GitHub organization / kolaborator eksternal secara gratis).
2. Buka dashboard **Vercel** -> **Add New Project** -> pilih repo `PeopleInsight`:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Tambahkan **Environment Variables** pada Project Settings:
   - `VITE_SUPABASE_URL` = URL project Supabase Anda
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = Publishable / anon key project Supabase Anda
   - *(JANGAN pernah mengisi `SUPABASE_SERVICE_ROLE_KEY` di Vercel).*
4. Klik **Deploy**. File `vercel.json` sudah menyediakan rewrite `/(.*) -> /index.html` agar refresh deep-link bekerja normal.
5. **Alternatif jika integrasi Git terkendala:** Pemilik dapat menjalankan `npx vercel --prod` dari checkout lokal teruji tanpa upgrade plan.

---

## 3. Smoke Test Pasca-Deploy (HTTPS) & UAT HP

Setelah domain `https://*.vercel.app` aktif:
1. Uji deep-link refresh langsung ke `/admin/employees` dan `/employee/attendance` (`T28`).
2. Uji check-in & check-out menggunakan **HP nyata** pada koneksi HTTPS Vercel di dalam dan luar radius kantor yang dikonfigurasi di `/admin/settings` (`T10`–`T11`).
3. Uji isolasi lintas user pada API & preview dokumen/foto privat (`T02`–`T04`, `T08`, `T21`).
4. Pastikan 5 akun dapat login dengan peran masing-masing (`T30`).

---

## 4. Kebijakan Retensi & Pembersihan Pasca-Penilaian

- Seluruh foto absensi, bukti izin, dan dokumen `SAMPLE` hanya digunakan untuk evaluasi akademik.
- Maksimal **30 hari setelah penilaian selesai**, pemilik proyek menghapus seluruh objek pada 3 private Storage buckets dan menonaktifkan/menghapus akun uji dari Supabase Dashboard apabila tidak lagi diperlukan.
