# G14.1 — Remaining Security Risks & Production Readiness Assessment

> **Tanggal Evaluasi:** 20 Desember 2026  
> **Status Kesiapan Produksi Saat Ini:** **BELUM SIAP DEPLOY PRODUKSI (`HOLD / DEFERRED`)** hingga verifikasi PostgreSQL live lokal (`0001`–`0017`) diselesaikan dan disetujui pemilik.

---

## 1. Risiko Keamanan Tersisa (Residual Risks)

| ID Risiko | Tingkat | Deskripsi Risiko | Mitigasi Saat Ini & Aksi Lanjutan |
|---|---|---|---|
| **RR-01** | **HIGH (Operasional)** | Migrasi `0007`–`0017` (11 migrasi bertumpuk) belum pernah dijalankan pada engine PostgreSQL riil. Potensi error sintaksis minor, urutan constraint, atau interaksi trigger/RLS hanya dapat terdeteksi pasti melalui eksekusi live. | Validasi statis selesai (100% `SET search_path = ''`, 0 destructive drop). **Wajib** jalankan seluruh migrasi `0001`–`0017` dan `g14_1_security_regression.sql` pada PostgreSQL lokal terisolasi sebelum menyentuh produksi. |
| **RR-02** | **MEDIUM** | Evaluasi UI frontend untuk scope berjenjang (`department` / `branch` / `business_unit`) tidak menyimpan pohon pemetaan `scope_id -> company_id` di browser saat `scope = 'any'` (hanya grant `scope_type = 'company'` yang difilter langsung ke `activeCompanyId` di UI). | PostgreSQL (`has_any_operational_permission` & seluruh RLS di `0017`) melakukan resolusi `resolve_scope_company_id(scope_type, scope_id) = active_company_id` secara otoritatif di server. Risiko terbatas pada kemungkinan tombol UI tampil sesaat bagi pengguna dengan role departemen di Co A yang pindah ke Co B sebelum server menolak `FORBIDDEN`. Dapat disempurnakan dengan menyertakan `company_id` pada item `grants[]` di `get_my_permissions()` saat fase berikutnya. |
| **RR-03** | **MEDIUM** | Beberapa RPC baca/tulis G13B/G7/G8 minor yang tidak termasuk 47 fungsi yang diperbarui di `0017` (mis. `admin_upsert_business_unit`, `admin_upsert_branch`, `admin_upsert_leave_type`, `admin_upsert_shift`) mengandalkan trigger `sync_company_id_from_active_context` + `can_access_company` untuk isolasi `INSERT`. | Trigger `BEFORE INSERT` pada 26 tabel di `0017` menjamin `company_id` selalu tertanam benar dan menolak penulisan lintas tenant, sementara RLS `0017` mengisolasi `SELECT`. Pada G9 uji SQL live, pastikan setiap RPC CRUD diuji untuk operasi `UPDATE` lintas perusahaan (menolak target ID milik Co B). |
| **RR-04** | **LOW** | Ukuran bundle utama frontend (`dist/assets/index-*.js` ~926 kB raw / 221 kB gzip) meningkat seiring penambahan modul G7–G14 (tanpa implikasi keamanan langsung, hanya performa initial load). | Dapat dioptimalkan dengan `React.lazy()` route code-splitting pada fase optimasi performa tanpa biaya Rp0. |
| **RR-05** | **LOW (Akademik)** | Keterbatasan bawaan proyek universitas Rp0: browser GPS dan foto selfie bukan sistem anti-spoofing/biometrik, payroll bersifat simulasi akademik tanpa pajak/BPJS, dan hanya menggunakan data sintetis. | Didokumentasikan secara eksplisit pada `PRD_PeopleInsight.md`, `MANUAL_BOOK.md`, dan antarmuka aplikasi. |

---

## 2. Penilaian Kesiapan Produksi (Production Readiness Verdict)

- **Kesiapan Kode Sumber (Source-Code Level):** **TINGGI (`READY FOR LOCAL DB INTEGRATION`)** — seluruh 14 temuan audit `G14.1-F01` s.d. `G14.1-F14` telah diperbaiki secara arsitektural, 21/21 file unit test (101/101 tes) lulus, `lint`/`typecheck`/`build` bersih.
- **Kesiapan Deploy ke Produksi Cloud:** **DITAHAN (`NOT READY — BLOCKED BY DEFERRED LIVE SQL VERIFICATION`)** — tidak diizinkan menerapkan migrasi `0007`–`0017` ke database produksi Supabase sebelum:
  1. Eksekusi bersih `0001`–`0017` pada PostgreSQL/Supabase lokal terisolasi berhasil 100%.
  2. `supabase/tests/g14_1_security_regression.sql` dan suite `g7`–`g14` lulus 100% di PostgreSQL live.
  3. Uji konkurensi 2 sesi & UAT manual 5 akun demo di browser lokal terkonfirmasi tanpa regresi.
