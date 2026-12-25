# G9.3H Package B — Laporan Hardening Master-Data Multi-Company

**Tanggal:** 2026-12-20 · **Lingkungan:** PostgreSQL lokal 17.12 `127.0.0.1:54322` saja (Docker `desktop-linux`, `linked_project: null`) · **Produksi:** tidak disentuh · **Biaya:** Rp0

## 1. Ruang lingkup
Migrasi aditif tunggal: [`0024_g9_3h_multi_company_master_data_hardening.sql`](../supabase/migrations/0024_g9_3h_multi_company_master_data_hardening.sql). Migrasi 0001–0023 tidak diubah.

| Defect | Perbaikan |
|---|---|
| DEF-G9.3-20 | `create_leave_request`, `resubmit_leave_request`, trigger `sync_leave_request_type` kini mencari `leave_types` per `company_id` karyawan; `company_id` di-stamp eksplisit. `admin_upsert_company` menyemai `annual_leave`/`sick`/`permission` untuk perusahaan baru (idempoten); backfill untuk perusahaan yang sudah ada. |
| DEF-G9.3-21 | 10 UNIQUE global diganti index unik per perusahaan (`leave_types`, `leave_policies` (+version), `workforce_policies`, `shifts`, `shift_templates`, `overtime_policies`, `business_units`, `branches`, `job_grades`, `job_positions`). Penomoran versi `admin_upsert_leave_policy` kini per perusahaan. |
| DEF-G9.3-22 | Proteksi dua lapis: FK komposit native `(company_id, office_id)` → `office_locations`, `(company_id, leave_type_id)` & `(company_id, leave_type)` → `leave_types`, `attendance_daily_facts (company_id, leave_type)`; plus trigger `trg_02_attendances_same_company` dan `trg_03_leave_requests_same_company` (`CROSS_COMPANY_FORBIDDEN`). Urutan trigger deterministik `trg_01` sync → `trg_02` → `trg_03`. |

**Temuan saat implementasi (bukan defect baru):** percobaan pertama gagal `2BP01` karena dua FK legacy (`leave_requests_leave_type_code_fkey`, `attendance_daily_facts_leave_type_fkey`) bergantung pada `leave_types_code_key`. Diselesaikan di 0024 yang sama dengan menambah unique komposit dulu, memindahkan FK ke versi komposit, lalu drop constraint lama — tanpa `CASCADE`, tanpa kehilangan data. Gerbang audit pra-migrasi (0 duplikat, 0 FK lintas perusahaan) ada di awal migrasi dan akan abort bila gagal.

## 2. Bukti verifikasi (dijalankan nyata)
| Pemeriksaan | Hasil |
|---|---|
| Migrasi diterapkan | **24/24** (0001–0024), juga replay bersih via `supabase db reset` |
| Constraint global lama tersisa | 0 |
| RLS | 52/52 tabel |
| SECURITY DEFINER dengan `search_path` kosong | 145/145 |
| Constraint invalid | 0 |
| Fungsi trigger baru executable oleh `authenticated`/`anon`/`PUBLIC` | tidak (direvoke) |
| SQL acceptance | **18/18 PASS** (termasuk TEST 11–13 baru di `g14_1_security_regression.sql`) |
| Blok keamanan terautentikasi | **9/9 PASS** ([skrip](../../../.gemini/antigravity/brain/8db31454-b383-4825-b2db-bcfa656bdc04/scratch/security_9_blocks_0024.sql)) |
| Konkurensi dua sesi | **5/5 PASS**; skenario 5 menunjukkan S2 menunggu advisory lock `objid 3746441458` yang dipegang S1 (`granted=f`), lalu `PERIOD_FINALIZED` |
| `seed.sql` 2× | idempoten |
| lint / typecheck / Vitest / build | 0 / 0 / **21 file, 101/101** / berhasil |

Tes baru mencakup: Co B otomatis punya 3 jenis izin standar dengan UUID berbeda dari PI-HQ; Co B submit/resubmit `permission` terikat ke leave type Co B; kode khusus Co A ditolak untuk karyawan Co B; kode identik lintas perusahaan diterima di 10 tabel (policy v1 masing-masing); duplikat dalam satu perusahaan ditolak `23505`; `attendances.office_id`/`department_id` dan `leave_requests.leave_type_id` lintas perusahaan ditolak `CROSS_COMPANY_FORBIDDEN`; `attendance_daily_facts` lintas perusahaan ditolak `23503`.

## 3. Catatan
- **Bukti Kunci Advisory Payroll Pasca-`0024` (`REQUIRES CONTROLLED LOCAL RERUN`):** Pada `task-2701.log`, kontensi advisory lock antar dua aktor berbeda (`S1` Finance Approver `granted=t` vs `S2` HR Manager `granted=f` pada `classid=4294967295`, `objid=3746441458`, berakhir `ERROR: PERIOD_FINALIZED`) teramati nyata, namun kolom `matches_canonical_payroll_key` bernilai `f` karena bug perbandingan `oid` tak bertanda vs `hashtext()` bertanda (`int4` negatif `-548525838`) pada query observer harness, dan `company_id` sandbox terpotong oleh `Select-Object -Last 40`. Sesuai kebijakan bukti ketat, pencocokan hash kunci kanonik pasca-`0024` **tidak diklaim terverifikasi langsung** dan ditandai `REQUIRES CONTROLLED LOCAL RERUN` menggunakan query 64-bit `(classid, objid)` yang dikoreksi (rincian lengkap di [G9_3_CONCURRENCY_TEST_REPORT.md](G9_3_CONCURRENCY_TEST_REPORT.md)).
- Setelah semua uji, DB lokal di-reset: kini bersih (24 migrasi + `seed.sql`, tanpa baris sandbox).
- Tidak ada defect P0/P1 baru. Migrasi 0025 tidak dibuat. G15 belum dimulai.
