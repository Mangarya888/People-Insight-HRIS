# G15-B.3 — Laporan Keamanan & Isolasi Multi-Perusahaan

- **Tanggal:** 2026-12-21
- **Lingkungan:** Lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322`, `linked_project = false`)
- **Metode:** `PASS AUTHENTICATED` dengan real JWT + `ANON_KEY` (0 bypass `service_role`)

## Inventaris Keamanan Database (Post-0029)
- **Migrasi terpasang:** `29/29` (`0001`–`0029`, migrasi `0001`–`0028` tidak diubah).
- **Tabel dengan RLS aktif:** `54/54` (termasuk tabel baru `public.notifications`).
- **Fungsi `SECURITY DEFINER` dengan `search_path = ''`:** `160/160`.
- **Bucket Storage privat:** `4/4`.
- **Constraint publik belum tervalidasi:** `0`.

## Hasil Pengujian 8 Persona (`35/35 PASS AUTHENTICATED`)
- `P0` (Global Super Admin), `P1` (PI-HQ Legacy Admin), `P3` (Finance Approver), `P4` (ENG Dept Manager), `P5`/`P6` (ENG/OPS Employees), `P7` (PI-SG Company Admin), `P8` (PI-SG Employee), `P9` (Dual-Company Admin).
- Isolasi lintas perusahaan (`PI-HQ` vs `PI-SG`) lulus 100% pada API, RPC, monitoring SLA, notifikasi, dan Company Switcher (`J10`).
- Proteksi route `/admin/access-control`, `/admin/approval-workflows`, `/admin/approval-monitoring` untuk karyawan biasa (`P5`) mengarah ke `/403` (`J12`).
- Anti-self-elevation, anti-self-approval, anti-re-delegation, dan append-only trigger pada `approval_step_decisions` (`prevent_approval_decision_mutation`) terverifikasi aktif.
- Nol panggilan ke luar `127.0.0.1` (`externalReqs=0`).

> Peringatan: Hasil ini hanya berlaku pada lingkungan PostgreSQL/Supabase lokal dan tidak menggantikan penetration test / UAT pada lingkungan cloud staging/produksi.
