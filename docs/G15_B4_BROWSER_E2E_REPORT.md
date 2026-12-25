# G15-B.4 — Browser E2E, Visual QA & Performance Benchmark Report

- **Milestone:** G15-B.4 (Batch 4)
- **Runtime:** Vite terisolasi `http://127.0.0.1:5175` (diarahkan ke Supabase lokal `http://127.0.0.1:54321` via env proses; 0 akses `.env.local` maupun remote `supabase.co`) + Chrome CDP `Chrome/159.0.8154.113` (`127.0.0.1:9222`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.

## 1. Perjalanan End-to-End (`J1–J12` — `12/12 PASS`)

| ID | Deskripsi | Status | Bukti Aktual |
|---|---|---|---|
| `J1_ONBOARDING` | Create `PI-B4-E2E` → undangan `create`/`send` → dokumen privat PDF | **PASS** | `emp=PI-B4-E2E`, `inv_status=sent`, `doc=private_pdf` |
| `J2_NORMAL_ATTENDANCE` | Absensi normal via rekonsiliasi terautentikasi | **PASS** | `accepted=1`, `worked_minutes=540` |
| `J3_LATE_ATTENDANCE` | Terlambat (`08:25` vs `08:00`) | **PASS** | `late_minutes=25`, `status=late` |
| `J4_GPS_REJECTION` | Koordinat sintetis di luar radius (`-5.10, 119.48`) | **PASS** | HTTP `400` (`OUTSIDE_RADIUS`, negative expected) |
| `J5_ATTENDANCE_CORRECTION` | Koreksi absensi disetujui (`both_times`) | **PASS** | `approved_count=1` |
| `J6_EMPLOYEE_TRANSFER` | Mutasi massal `preview` + `commit` + replay | **PASS** | `commit_applied=1`, `replay=true` |
| `J7_SCHEDULE_REVISION` | Revisi jadwal `v1 → v2` + tolak versi basi | **PASS** | `new_ver=2`, `stale_409=true` (`OPTIMISTIC_LOCK_CONFLICT_409`) |
| `J8_EMPLOYEE_LEAVE` | Cuti `approved` memblokir bentrok absensi | **PASS** | `leave_conflict_blocked=true` (`LEAVE_CONFLICT`) |
| `J9_EMPLOYEE_OFFBOARDING` | Offboarding menjaga histori dokumen | **PASS** | `status=inactive`, `docs_preserved=1` |
| `J10_MULTI_COMPANY_BROWSER` | Switcher `PI-HQ ↔ PI-SG` di Chrome (`P9`) | **PASS** | `j10_verify.cjs`: header `PI-HQ · Asia/Makassar` ↔ `PI-SG · Asia/Singapore`, headcount `5 → 2`, presence `6,4% → 3,4%`, donut `68/5/5 → 28/1` |
| `J11_OVERNIGHT_SHIFT` | Shift overnight `22:00–06:00` lintas hari | **PASS** | `worked_minutes=480`, `invariant_ok=true` |
| `J12_CONCURRENT_CHECKIN` | 2 sesi check-in bersamaan | **PASS** | `rows=1`, `codes=0/3` |

**Diagnostik Browser (suite utama):** `consoleErrors = 0`, `pageExceptions = 0`, `httpErrorsTotal = 0`, `unexpectedHttpErrors = 0`. *(HTTP `400` hanya pada negative test API `J4` & `J7` yang memang diharapkan.)*

## 2. Visual QA 4 Viewport — Palet Resmi **Prussian & Celadon** (`16/16 PASS`, `18` PNG)

Lokasi artefak screenshot sementara: `<brain>/scratch/screenshots/`:
- `dashboard_{1440,1280,768,390}.png`
- `employees_{1440,1280,768,390}.png` + `employees_drawer_1440.png`
- `scheduling_{1440,1280,768,390}.png`
- `ess_dashboard_{1440,1280,768,390}.png`
- `j10_pi_sg_1440.png`

| Kriteria | Hasil Aktual | Status |
|---|---|---|
| Horizontal overflow (`scrollWidth <= innerWidth`) | `false` di **16/16** kombinasi (`1440`, `1280`, `768`, `390` px) | **PASS** |
| Palet Prussian & Celadon | Canvas **`#F4F7F6`**, Sidebar **`#13222E`**, Primary **`#2F6660`** | **PASS** |
| Grafik Recharts 2.15 (`AdminDashboardPage`) | `charts=2` (bar mingguan `#2F6660`/`#C58A34` + donut `#13222E`/`#2F6660`/`#C58A34`) | **PASS** |
| Tombol `Keluar` tunggal | `logoutBtns=1` di **16/16** view | **PASS** |
| Teks legacy `"Mode simulasi akademik"` di `AppShell` | `false` di **16/16** view | **PASS** |
| Slide-over drawer Detail Karyawan (`employees_drawer_1440.png`) | Seksi **Timeline Kontrak Efektif**, **Riwayat Penempatan**, dan **Status Lifecycle & Undangan** utuh, `.tabular-nums`, `StatusChip` berikon Lucide SVG | **PASS** |

*Temuan minor P3 non-blocker:* `DEF-G15B4-UI-MINOR-01` (sisa label `"WITA"` di footer `LoginPage` & `FreshnessBanner`) dan `DEF-G15B4-UI-MINOR-02` (truncation ringan `"Ringkasan ..."` pada topbar mobile `390px`).

## 3. Performance Benchmark (`EXPLAIN (ANALYZE, BUFFERS)`)

| Query | Planning (ms) | Execution (ms) | Buffers | Scan / Plan |
|---|---:|---:|---|---|
| **Q1** Employee list (`company_id`, `ORDER BY employee_code LIMIT 25`) | `1.239` | `0.583` | `4 hit / 0 read` | Seq Scan + Quicksort (5 rows demo; indeks `uq_employees_company_code` tersedia) |
| **Q2** Attendance dashboard summary (`company_id`, 1 bln) | `1.561` | `0.092` | `5 hit / 0 read` | Seq Scan + Aggregate (86 rows demo; `idx_attendances_company_date` tersedia) |
| **Q3** Employee schedule lookup (`company_id`, `employee_id`, 1 bln) | `0.227` | `0.214` | `5 hit / 0 read` | Seq Scan + Quicksort (27 rows demo) |
| **Q4** Attendance history (`company_id`, `employee_id`, `LIMIT 30`) | `0.067` | `0.036` | `5 hit / 0 read` | Seq Scan + Quicksort (86 rows demo) |

Seluruh 4 query sub-milidetik dengan **`0` disk read** (`100% shared hit`).
