# PeopleInsight — Project Progress Tracker

> **Terakhir Diperbarui:** 9 Desember 2026 | **Gate Aktif:** G6 (Release, Hardening, Deployment & Academic Docs)  
> **Status Legend:** `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `COMPLETED`  
> **Aturan Pelaporan:** Fitur atau gate hanya boleh ditandai `COMPLETED` setelah acceptance criteria, unit/SQL/E2E tests, build/lint/typecheck, dan visual quality checks yang relevan diverifikasi dengan bukti aktual.

---

## Ringkasan Status per Gate

| Gate | Nama Gate | Status | Ringkasan Pencapaian | Prasyarat / Blocker |
|---|---|---|---|---|
| **G0** | Planning & High-Fidelity UI Prototype | `COMPLETED` | Disetujui pengguna (`"g0 disetujui lanjutkan g1"`). | — |
| **G1** | Project Foundation, Auth, Master & RLS | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"sudah berhasil lanjut"`). | — |
| **G2** | Employee Self-Service & Documents | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"g2 sudah berhasil"`). | — |
| **G3** | Smart Attendance & Leave Management | `IN PROGRESS` | Pengajuan/persetujuan izin + pengaturan kantor berhasil diuji; tombol koordinat perangkat ditambahkan. | UAT fisik check-in/out HP via HTTPS (`T10`, `T14`) menunggu deploy Vercel HTTPS. |
| **G4** | Simple Payroll & PDF Payslip | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"lanjut kan testing sudah berhasil"`). | — |
| **G5** | Data Engineering, Analytics & Reports | `COMPLETED` | Dikonfirmasi berhasil oleh pengguna (`"oke aman semua lanjut"`). | — |
| **G6** | Hardening, QA, Deploy & Academic Docs | `IN PROGRESS` | Code hardening (`0` lint warnings, split chunks, dead code removed), 29/29 unit tests, secret scan `PASS`, Python/Pandas `PASS`, serta `README.md`, `ERD.md`, `DEPLOYMENT.md`, `TEST_REPORT.md`, `ACADEMIC_OUTLINE.md` selesai. | Deploy Vercel Hobby (`T29`), UAT 5 akun & HP HTTPS (`T10`, `T14`, `T30`), serta inspeksi screenshot browser (`VQ-06`/`VQ-07`) menunggu eksekusi pemilik proyek di cloud/HTTPS. |

---

## Ringkasan Verifikasi Akhir (9 Des 2026)

- **`npm run lint`:** **PASS** (0 errors, 0 warnings).
- **`npm run typecheck`:** **PASS** (exit code `0`).
- **`npm run test`:** **PASS** (`7` test files, `29` tests passed).
- **`npm run build`:** **PASS** (exit code `0`, bundle vendor terpisah).
- **Secret scan (`src/` & `dist/`):** **PASS** (0 temuan `SERVICE_ROLE` / `service_role`).
- **`python scripts/validate_csv.py`:** **PASS** (`total=6, valid=2, rejected=4`; `presence=70.0%, late=28.57%, absent=10.0%`).
- **Cloud Deploy & HP UAT (`T10`, `T14`, `T29` cloud, `T30`, `VQ-06`/`VQ-07`):** **BLOCKED** — menunggu push ke GitHub personal pemilik, deploy Vercel Hobby (`docs/DEPLOYMENT.md`), dan pengujian perangkat HTTPS nyata.
