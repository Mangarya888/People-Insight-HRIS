# PeopleInsight Enterprise HRIS — G15 End-to-End (E2E) Test Plan

> **Versi:** 1.0 (G15 Preparation — Menunggu Persetujuan Pemilik untuk Eksekusi)  
> **Tanggal:** 20 Desember 2026  
> **Baseline Kode & Skema:** Migrasi `0001`–`0024` (`24/24` lokal terverifikasi) · `18/18` SQL acceptance · `9/9` blok keamanan · `101/101` Vitest (mocked) · `0` cacat G9.3 terbuka  
> **Target Lingkungan G15:** **100% Lokal Terisolasi** (`http://127.0.0.1:54321` Supabase API, `127.0.0.1:54322` PostgreSQL `17.12`, `http://localhost:5173` Vite dev server)  
> **Anggaran Infrastruktur:** **Rp0** · **Database Produksi & Deployment Cloud:** **DIKECUALIKAN / DILARANG DISENTUH**

---

## 1. Tujuan & Ruang Lingkup G15

Gate **G15** memverifikasi bahwa seluruh aplikasi **PeopleInsight Enterprise HRIS** (Frontend React 19 + Supabase Auth + PostgreSQL RLS + SQL RPC + Private Storage + PDF/CSV Export) berfungsi secara **end-to-end nyata pada browser terhadap backend Supabase lokal** — bukan unit test *mocked* — di seluruh **10 modul utama**:

1. **Employee Management** (master karyawan, penautan akun, profil ESS, dokumen privat & versi)
2. **Organization Structure** (unit bisnis, cabang, departemen hierarkis, grade, posisi, penugasan primer/sekunder/acting, garis pelaporan solid/dotted & anti-cycle)
3. **Attendance & GPS** (pengaturan kantor 24 jam, check-in/check-out kamera + geofence server, koreksi absensi & timeline)
4. **Scheduling** (kebijakan jam kerja, shift reguler/fleksibel/overnight, template rotasi, generate jadwal massal & tampilan jadwal karyawan)
5. **Leave Management** (jenis izin per perusahaan, kebijakan berversi, penugasan karyawan, akrual, pengajuan, pengembalian/resubmit, potongan FEFO & ledger imutabel)
6. **Overtime** (kebijakan lembur, pengajuan lembur terverifikasi absensi, persetujuan multi-tahap & masuk draft payroll)
7. **Approval Engine** (konfigurasi workflow berversi G13D, approval inbox terpadu, eskalasi SLA, audit log append-only & anti-dual-execution)
8. **Payroll & Payslip** (komponen gaji integer IDR, generate draft bulan selesai WITA, finalisasi imutabel, status pembayaran simulasi, unduh PDF payslip & verifikasi kunci advisory kanonik)
9. **RBAC & Delegation** (role dinamis, permission ter-scope company/BU/department/branch, delegasi berjangka waktu/revokasi, isolasi PII Finance Approver, menu dinamis & halaman `/403`)
10. **Multi-Company Isolation** (grup perusahaan, multi-perusahaan, Company Switcher, isolasi tenant penuh, kode master identik lintas perusahaan pasca-`0024`, deaktivasi/reaktivasi & Group Dashboard masking payroll)

### Di Luar Ruang Lingkup G15
- Tidak ada migrasi `0025` atau perubahan skema produksi.
- Tidak ada deployment Vercel atau koneksi ke proyek Supabase remote/produksi.
- Tidak ada transaksi bank nyata, perhitungan pajak/BPJS otomatis, atau data PII/dokumen identitas nyata (100% data sintetis & `SAMPLE`).

---

## 2. Arsitektur & Prasyarat Lingkungan Uji (Lokal Rp0)

> **Catatan Status Saat Ini:** Docker Desktop dan Supabase lokal sedang **BERHENTI** pasca-restart server. Jangan dijalankan sebelum pemilik menyetujui fase eksekusi G15.

| Komponen | Target Lokal | Verifikasi Prasyarat Sebelum Run G15 |
|---|---|---|
| **Docker Desktop** | Context `desktop-linux` | `docker context show` = `desktop-linux`; tidak menghapus volume Docker. |
| **Supabase Lokal** | API `127.0.0.1:54321`, DB `127.0.0.1:54322`, Studio `127.0.0.1:54323` | `supabase/config.jsonc` mengarah ke `127.0.0.1`; `supabase/.temp/project-ref` tidak ada (`linked_project = null`). |
| **Skema DB** | `0001`–`0024` (`24/24`) + `seed.sql` | Verifikasi non-destruktif `supabase migration up` (tanpa reset bila sudah bersih pasca-G9.3H). |
| **Frontend Lokal** | Vite `http://localhost:5173` | Variabel `VITE_SUPABASE_URL=http://127.0.0.1:54321` & `VITE_SUPABASE_ANON_KEY=<local-anon-key>` di-set sementara pada shell lokal saja (jangan menimpa `.env.local` remote milik pemilik tanpa izin!). |
| **Browser Uji** | Chromium / Chrome DevTools | Menguji viewport desktop (`1440px`, `1280px`), tablet (`768px`), dan mobile (`390px`, `360px`) beserta audit visual `VQ-01`–`VQ-08` (`docs/UI_UX.md` v1.1). |
| **Kamera & Geolocation** | Simulasi sensor browser lokal (Chromium DevTools Sensors / fake media device) atau izin eksplisit pemilik untuk perangkat fisik | Dokumentasikan secara transparan keterbatasan anti-spoof browser GPS & non-biometrik selfie sesuai PRD. |

---

## 3. Urutan Fase Eksekusi G15 (Bertahap & Dapat Diulang)

| Fase | Nama Fase | Fokus Pengujian | Bukti Wajib |
|---|---|---|---|
| **G15.0** | Preflight & Rerun Konkurensi Terkontrol | 1. Start Docker & Supabase lokal (hanya setelah persetujuan pemilik).<br>2. Jalankan **controlled local rerun** Scenario 5 (`run_concurrency_5.ps1` dengan query 64-bit `(classid, objid)`) untuk menutup bukti pencocokan hash kunci advisory payroll pasca-`0024`.<br>3. Jalankan `scripts/dev-db-verify.ps1 -RunLocalSuite -ConfirmLocalOnly`. | Output `company_id`, `month_start`, `calc_hash`, `expected_classid/objid`, `observed_classid/objid`, `matches_canonical_payroll_key = t` + `18/18` SQL PASS. |
| **G15.1** | Provisioning Data & Persona Uji | Jalankan `seed_historical_demo.sql` (untuk `PI-HQ` Nov 2026) dan provisioning akun lokal terisolasi (5 akun dasar `PI-HQ` + akun tambahan lokal untuk persona Finance, Dept Manager, Delegate, & Company B — rincian di [G15_TEST_DATA_STRATEGY.md](G15_TEST_DATA_STRATEGY.md)). | Daftar akun aktif tanpa kredensial dalam dokumen; verifikasi `admin_list_provisioned_profiles()` dan keanggotaan `PI-HQ` & `PI-SG`. |
| **G15.2** | E2E Core HRIS & Organization (`M1`–`M4`) | Browser E2E: Employee CRUD + ESS + Documents, Organization Hierarchy + Reporting Lines, Office Settings 24h + Attendance Check-In/Out + Corrections, Shift & Workforce Scheduling. | Screenshot UI + verifikasi state PostgreSQL & Storage signed URL. |
| **G15.3** | E2E Leave, Overtime & Approval Engine (`M5`–`M7`) | Browser E2E: Leave Types/Policies/Accrual/FEFO/Return/Resubmit, Overtime verified against attendance, G13D Workflow Versioning + Approval Inbox + Anti-Dual-Execution. | Screenshot timeline + query ledger/approval logs append-only. |
| **G15.4** | E2E Payroll, Analytics & CSV/PDF (`M8`) | Browser E2E: Salary Components, Draft Payroll Nov 2026 (termasuk lembur terverifikasi), Finalize Immutable, Payment Status Simulation, Unduh PDF Payslip, People Analytics & Workforce Analytics, CSV Import/Export. | Rekonsiliasi angka integer IDR manual vs DB vs PDF; verifikasi blokir mutasi pasca-finalisasi (`PERIOD_FINALIZED`). |
| **G15.5** | E2E Security, RBAC, Delegation & Multi-Company (`M9`–`M10`) | Browser E2E + Direct REST/RPC negative tests: Scope isolation, Finance PII zero-leak, Delegation active/expired/revoked, Company Switcher stale-cache clear, Company B standard leave types & identical master codes (`0024`), Company deactivation/reactivation, Group Dashboard masking. | Bukti HTTP/RPC rejection (`403`/`FORBIDDEN`/`CROSS_COMPANY_FORBIDDEN`) + screenshot `/403` & Company Switcher. |
| **G15.6** | Visual QA (`VQ-01`–`VQ-08`), Responsif & Laporan Akhir | Audit visual pada `1440`, `1280`, `768`, `390`, `360` px sesuai Forest Green & Warm Ivory + Anti-AI-Slop Contract; susun `G15_E2E_EXECUTION_REPORT.md`. | Screenshot nyata per viewport + matriks PASS/FAIL/BLOCKED lengkap. |

---

## 4. Kriteria Masuk (Entry Criteria) & Keluar (Exit Criteria)

### Entry Criteria (Sudah Terpenuhi di G9.3H)
- [x] Migrasi `0001`–`0024` terverifikasi `24/24` lokal tanpa error.
- [x] Seluruh `22/22` cacat `DEF-G9.3-01`–`22` berstatus `CLOSED` ([G9_3_REMAINING_DEFECTS.md](G9_3_REMAINING_DEFECTS.md)).
- [x] `18/18` SQL acceptance, `9/9` blok keamanan, dan `101/101` unit test frontend lulus.
- [ ] Persetujuan eksplisit pemilik untuk menyalakan Docker Desktop & Supabase lokal serta memulai fase eksekusi G15.

### Exit Criteria (Wajib Lulus untuk Menutup G15)
1. **100% test case P0/Security** (`TC-M01` s.d. `TC-M10` bertanda P0/Security pada [G15_TEST_CASE_MATRIX.md](G15_TEST_CASE_MATRIX.md)) berstatus `PASS` dengan bukti nyata (atau terdokumentasi `BLOCKED` dengan alasan lingkungan yang objektif — tidak pernah dipalsukan).
2. **Controlled local rerun Scenario 5** menghasilkan `matches_canonical_payroll_key = t` dengan `company_id`, `month_start`, `calc_hash`, `observed_classid`, dan `observed_objid` terekam lengkap.
3. **0 kebocoran lintas tenant, 0 kebocoran PII Finance Approver, 0 bypass RLS/Storage, 0 error console runtime kritis.**
4. **Kualitas Visual `VQ-01`–`VQ-08`** lulus pada desktop (`1440`/`1280`) dan mobile (`390`/`360`), termasuk keterbacaan Bahasa Indonesia, zona waktu WITA, dan format Rupiah integer IDR.
5. **Tidak ada file rahasia/kredensial** masuk ke Git, log, maupun dokumen laporan.

---

## 5. Penanganan Risiko & Kebijakan Eskalasi Cacat

| Risiko | Mitigasi |
|---|---|
| **Konflik `.env.local` produksi saat menjalankan Vite lokal** | Jangan mengubah `.env.local` milik pemilik. Saat G15 berjalan, pass `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` lokal melalui environment shell sesi sementara atau `--mode local-e2e` yang tercantum di `.gitignore`. |
| **Ditemukan cacat P0/P1 baru saat E2E browser** | **STOP segera**, catat reproduksi, SQLSTATE/response HTTP, dan screenshot ke laporan cacat G15. Jangan membuat migrasi `0025` tanpa persetujuan eksplisit pemilik. |
| **Keterbatasan kamera/GPS fisik di localhost** | Gunakan Chromium fake video stream & DevTools Geolocation override untuk alur otomatis, dan minta izin eksplisit pemilik bila ingin melakukan UAT kamera/GPS perangkat fisik. |
| **Residu data E2E di DB lokal** | Semua uji destruktif atau Company B menggunakan prefix kode terkontrol (`E2E-*`) sesuai [G15_TEST_DATA_STRATEGY.md](G15_TEST_DATA_STRATEGY.md). |

---

## 6. Referensi Dokumen Pendamping G15

- [G15_TEST_CASE_MATRIX.md](G15_TEST_CASE_MATRIX.md) — Matriks skenario uji rinci per modul (10 modul, jalur positif, negatif & keamanan).
- [G15_TEST_DATA_STRATEGY.md](G15_TEST_DATA_STRATEGY.md) — Strategi data sintetis, isolasi `PI-HQ` vs `PI-SG`, seeding deterministik & kebersihan state.
- [G15_UAT_PERSONA_MATRIX.md](G15_UAT_PERSONA_MATRIX.md) — Matriks persona UAT, pemetaan hak akses RBAC, rute diizinkan/ditolak & skenario delegasi.
