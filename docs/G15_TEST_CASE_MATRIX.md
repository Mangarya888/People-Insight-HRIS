# PeopleInsight Enterprise HRIS — G15 Test Case Matrix (10 Modul)

> **Versi:** 1.0 (G15 Preparation) · **Tanggal:** 20 Desember 2026  
> **Cakupan:** 10 Modul Utama · **50 Skenario E2E** (30 P0, 20 P1 — Positif, Negatif, Keamanan RLS/RBAC, & Multi-Company) · **Rute Terverifikasi:** `src/app/router.tsx`  
> **Status Awal Semua Kasus:** `PENDING EXECUTION` (menunggu persetujuan pemilik untuk menyalakan lingkungan lokal G15)

---

## Legenda Prioritas & Tipe
- **P0 (Blocker):** Keamanan, isolasi tenant, integritas finansial/payroll, atau alur inti yang wajib lulus.
- **P1 (High):** Alur operasional utama, validasi bisnis, dan sinkronisasi lintas modul.
- **P2 (Medium):** Edge case UI, ekspor/impor, atau variasi tampilan responsif.
- **Tipe:** `POS` (Positive), `NEG` (Negative/Validation), `SEC` (Security/RLS/RBAC), `ISO` (Multi-Company Isolation), `CONC` (Concurrency).

---

## Modul 1 — Employee Management & ESS (`M01`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M01-01** | P0 | POS | HR Admin (`P1`) | `/admin/employees` (`admin_upsert_employee`, `admin_list_provisioned_profiles`) | Buka daftar karyawan `PI-HQ`, buat/ubah karyawan, pilih manajer langsung, dan tautkan akun employee dari dropdown profil terprovision. | Karyawan tersimpan dengan `company_id = PI-HQ`; dropdown menampilkan akun `PI-HQ` unlinked (`DEF-G9.3-17`); karyawan sendiri tidak muncul di daftar opsi manajer sendiri. |
| **TC-M01-02** | P1 | NEG | HR Admin (`P1`) | `/admin/employees` (`admin_upsert_employee`) | Coba ciptakan siklus manajer (`A → B → A`) atau tautkan profil yang sudah terpakai karyawan lain. | Ditolak server dengan pesan validasi yang jelas (anti-cycle / duplikasi profil); data lama tetap utuh. |
| **TC-M01-03** | P1 | POS | Employee (`P5`) | `/employee/profile` (`update_own_profile`) | Perbarui nomor telepon, alamat, kontak darurat; amati indikator kelengkapan profil. | Perubahan tersimpan; field sensitif (kode karyawan, departemen, gaji, status) tidak dapat diubah karyawan; kelengkapan profil ter-update akurat. |
| **TC-M01-04** | P0 | POS/SEC | Employee (`P5`) & HR Admin (`P1`) | `/employee/profile`, `/admin/documents` (private bucket `employee-documents`) | Karyawan unggah dokumen `SAMPLE` (versi 1 & versi 2), HR verifikasi dokumen; coba akses URL dokumen milik karyawan lain oleh `P6`. | Signed URL berumur pendek bekerja untuk pemilik & HR; versi 2 tercatat rapi; `P6` ditolak mengakses path/signed URL dokumen `P5`. |
| **TC-M01-05** | P0 | SEC | Employee (`P5`) | Direct PostgREST/RPC | Karyawan mencoba `UPDATE` langsung tabel `employees` (mengubah `status`/`department_id`) atau memanggil `admin_upsert_employee`. | Ditolak RLS / `FORBIDDEN` di PostgreSQL; tidak bergantung hanya pada guard UI. |

---

## Modul 2 — Organization Structure (`M02`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M02-01** | P1 | POS | HR Admin (`P1`) | `/admin/organization` (`admin_upsert_business_unit`, `branch`, `job_grade`, `job_position`, `department_hierarchy`) | Buat Business Unit, Branch, Job Grade, Job Position, serta sub-departemen di bawah `ENG`; buka visualisasi pohon organisasi. | Seluruh entitas tampil di pohon hierarki (`admin_get_organization_tree`) dan terikat ke `PI-HQ`. |
| **TC-M02-02** | P1 | POS | HR Admin (`P1`) | `/admin/organization` (`admin_assign_employee`) | Tambahkan penugasan primer, penugasan sekunder/acting, lalu akhiri penugasan dengan tanggal efektif; periksa sinkronisasi field legacy `employees`. | Riwayat penugasan tersimpan kronologis; penugasan primer menyelaraskan `employees.department_id`/`position` tanpa mengubah snapshot payroll yang sudah final. |
| **TC-M02-03** | P1 | NEG | HR Admin (`P1`) | `/admin/organization` (`admin_upsert_reporting_line`) | Coba buat garis pelaporan solid atau dotted yang membentuk siklus (`PI-001 → PI-003 → PI-001`). | Ditolak PostgreSQL (anti-cycle untuk solid & dotted); data pelaporan tidak korup. |
| **TC-M02-04** | P0 | SEC | Dept Manager (`P4`) | `/admin/organization` | Login sebagai `department_manager` (`organization.view` saja tanpa `organization.manage`). | Dapat melihat struktur sesuai scope; tombol mutasi tersembunyi dan panggilan RPC mutasi langsung ditolak `FORBIDDEN`. |

---

## Modul 3 — Attendance & GPS (`M03`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M03-01** | P1 | POS | HR Admin (`P1`) | `/admin/settings` (`admin_upsert_office_location`) | Atur koordinat kantor, radius (`50–500 m`), jam kerja format **24 jam** (`TimePicker24h`, termasuk uji shift malam `22:00`–`06:00`), dan toleransi keterlambatan. | Pengaturan tersimpan di `office_locations` milik perusahaan aktif; input 24 jam tampil konsisten tanpa AM/PM; histori absensi lama tidak berubah. |
| **TC-M03-02** | P0 | POS | Employee (`P5`) | `/employee/attendance` (`record_check_in`, `record_check_out`) | Set sensor lokasi dalam radius kantor + akurasi `<= 50 m`, ambil foto selfie uji, lakukan check-in lalu check-out. | Timestamp dicatat server (WITA), jarak Haversine & akurasi lolos, foto tersimpan di bucket privat `attendance-photos`, `worked_minutes` terhitung saat check-out. |
| **TC-M03-03** | P0 | NEG | Employee (`P5`) | `/employee/attendance` (`record_check_in`) | Uji 3 skenario penolakan: (a) koordinat di luar radius kantor, (b) akurasi GPS `> 50 m`, (c) double check-in pada hari WITA yang sama. | Masing-masing ditolak server: `OUTSIDE_RADIUS`, `GPS_INACCURATE`, dan `ALREADY_CHECKED_IN`. |
| **TC-M03-04** | P1 | POS | Employee (`P5`), Manager (`P4`), HR (`P1`) | `/employee/attendance-corrections`, `/admin/attendance-corrections` (`create_attendance_correction_request`, `review_attendance_correction`) | Karyawan ajukan koreksi *missing check-out* (mis. kasus `PI-002` tidak lengkap di bulan belum final) dengan alasan & bukti → Manager & HR setujui. | `attendances.check_out_at` dan `is_corrected = true` diperbarui atomik; timeline koreksi append-only tercatat lengkap. |
| **TC-M03-05** | P0 | NEG | HR Admin (`P1`) | `/admin/attendance-corrections` (`review_attendance_correction`) | Coba setujui koreksi absensi pada tanggal milik bulan payroll yang **sudah `finalized`**. | Ditolak server dengan `PERIOD_FINALIZED`; catatan absensi & payroll final tetap imutabel. |

---

## Modul 4 — Scheduling (`M04`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M04-01** | P1 | POS | HR Admin (`P1`) | `/admin/workforce-scheduling` (`admin_upsert_workforce_policy`, `admin_upsert_shift`) | Buat shift reguler, shift fleksibel (window 60 mnt), dan shift overnight (`22:00`–`06:00`) dengan break berbayar/tidak berbayar & grace period. | Seluruh shift tersimpan dengan `expected_work_minutes` benar dan terisolasi ke `PI-HQ`. |
| **TC-M04-02** | P1 | POS | HR Admin (`P1`) | `/admin/workforce-scheduling` (`admin_upsert_shift_template`, `admin_generate_schedules_from_template`) | Buat template rotasi 7 hari (termasuk hari libur/day-off), lalu generate jadwal massal untuk departemen `ENG` pada kalender mingguan/bulanan. | Jadwal muncul di kalender mingguan & bulanan; log perubahan `schedule_change_logs` terekam; konflik jadwal terdeteksi. |
| **TC-M04-03** | P1 | POS/NEG | Employee (`P5`) | `/employee/attendance` (`EmployeeScheduleView`, `record_check_in`) | Verifikasi karyawan melihat jadwal shift aktifnya; uji check-in pada tanggal berstatus `is_day_off = true` dan perhitungan keterlambatan pada shift fleksibel. | Tampilan jadwal cocok dengan database; check-in reguler pada day-off ditolak sesuai aturan G8; keterlambatan shift fleksibel dihitung akurat. |
| **TC-M04-04** | P1 | POS | Employee (`P5`) | `/employee/attendance` (`record_check_out`) | Uji check-out lintas tengah malam pada jadwal shift overnight (`work_date = kemarin`, masih dalam jendela `+12 jam` dari `scheduled_end_at`). | `record_check_out` mengenali sesi check-in overnight kemarin dan menghitung `worked_minutes` dikurangi unpaid break. |

---

## Modul 5 — Leave Management (`M05`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M05-01** | P1 | POS | HR Admin (`P1`) | `/admin/leave-management` (`admin_upsert_leave_type`, `admin_upsert_leave_policy`, `admin_assign_employee_leave_policy`, `admin_run_leave_accrual`) | Buat jenis izin kustom, buat kebijakan cuti tahunan (12 hari, *upfront_annual* / *monthly_pro_rata* + elibilitas), tugaskan ke `PI-001`, dan jalankan akrual 2× berturut-turut. | Akrual run ke-1 membuat 1 lot kredit di `leave_balance_ledger`; run ke-2 **idempoten (`skipped: 1`, `created: 0`)**. |
| **TC-M05-02** | P0 | POS | Employee (`P5`), Manager (`P4`), HR (`P1`) | `/employee/leaves`, `/employee/approvals`, `/admin/leaves` (`create_leave_request`, `manager_review_leave_request`, `review_leave_request`) | `PI-001` (punya manajer) ajukan `annual_leave` 2 hari kerja → Manager setujui → HR setujui final. | Saldo di dashboard ESS berkurang tepat 2 hari kerja (Senin–Jumat) via alokasi FEFO; `leave_approval_logs` mencatat `submitted → manager_approved → approved` secara append-only. |
| **TC-M05-03** | P1 | POS | Employee (`P5`), Manager (`P4`) | `/employee/approvals`, `/employee/leaves` (`manager_review_leave_request`, `resubmit_leave_request`) | Manager mengembalikan (*return*) pengajuan cuti `PI-001` dengan catatan → `PI-001` revisi tanggal/alasan dan kirim ulang (*resubmit*). | Status kembali ke tahap `manager` (bukan terminal), histori `returned → resubmitted` tersimpan utuh. |
| **TC-M05-04** | P0 | NEG | Employee (`P5`) | `/employee/leaves` (`create_leave_request`) | Uji 4 penolakan: (a) saldo kurang (`INSUFFICIENT_LEAVE_BALANCE`), (b) rentang melewati batas efektif kebijakan (`POLICY_BOUNDARY_CROSSED`), (c) izin `sick` tanpa bukti (`VALIDATION_FAILED`), (d) bentrok dengan cuti/absensi existing (`LEAVE_CONFLICT`). | Keempatnya ditolak bersih oleh server PostgreSQL dengan pesan Indonesia yang tepat. |
| **TC-M05-05** | P1 | POS | HR Admin (`P1`) | `/admin/leave-management` (`admin_upsert_leave_policy`, `admin_run_leave_carry_forward`) | Edit kebijakan yang sudah dipakai → pastikan terbuat **versi 2** (versi 1 imutabel); jalankan carry-forward akhir tahun 2×. | Versi 1 tetap imutabel; carry-forward run ke-1 mencatat pasangan seimbang `carry_forward_out` & `carry_forward`, run ke-2 idempoten (`skipped: 1`). |

---

## Modul 6 — Overtime (`M06`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M06-01** | P1 | POS | HR Admin (`P1`) | `/admin/overtime` (`admin_upsert_overtime_policy`) | Tinjau/ubah kebijakan lembur (multiplier jam ke-1 & berikutnya weekday/holiday, pembulatan, batas harian & mingguan). | Kebijakan lembur tersimpan pada perusahaan aktif tanpa mengubah perhitungan lembur yang sudah disetujui sebelumnya. |
| **TC-M06-02** | P1 | POS | Employee (`P5`), Manager (`P4`), HR (`P1`) | `/employee/overtime`, `/admin/overtime` (`create_overtime_request`, `review_overtime_request`) | Karyawan ajukan lembur pada tanggal yang memiliki check-in & check-out nyata melebihi jadwal → Manager & HR setujui. | Durasi lembur terverifikasi (`approved_minutes`) dihitung dari irisan aktual absensi di luar jam kerja reguler + aturan pembulatan & batas cap; `calculated_amount` integer IDR tersimpan. |
| **TC-M06-03** | P0 | NEG | Employee (`P5`), HR (`P1`) | `/employee/overtime`, `/admin/overtime` | Ajukan/setujui lembur pada hari tanpa check-out lengkap (`OVERTIME_UNVERIFIED`) atau pada bulan payroll `finalized` (`PERIOD_FINALIZED`). | Ditolak server; tidak ada lembur fiktif masuk payroll. |

---

## Modul 7 — Approval Engine (`M07`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M07-01** | P1 | POS | Super Admin / HR (`P1`) | `/admin/approval-workflows` (`admin_upsert_approval_workflow`) | Konfigurasi workflow multi-tahap (mis. Leave: Step 1 `solid_manager` → Step 2 `hr`, Payroll: `finance`) dan buat versi baru saat versi lama sudah memiliki instance. | Versi lama imutabel; instance baru mengambil snapshot versi terbaru. |
| **TC-M07-02** | P0 | POS | Manager (`P4`), HR (`P1`), Finance (`P3`) | `/employee/approvals`, `/admin/approval-monitoring` (`process_approval_action`, `get_my_approval_inbox`) | Proses persetujuan beruntun melalui unified inbox; uji klik ganda / retry dengan `idempotency_key` sama. | Transisi tahap atomik, tidak menghasilkan keputusan ganda; audit trail pada `/admin/approval-monitoring` lengkap & append-only. |
| **TC-M07-03** | P0 | SEC | Employee (`P5`) / Manager (`P4`) | `/employee/approvals` (`process_approval_action`) | Uji 2 proteksi wajib: (a) pemohon mencoba menyetujui pengajuannya sendiri (*self-approval*), (b) mutasi langsung `leave_requests.status` pada request yang dikelola G13D. | (a) Ditolak server (`SELF_APPROVAL_FORBIDDEN` / `FORBIDDEN`); (b) Trigger `trg_leave_no_dual_approval` menolak dengan `USE_APPROVAL_ENGINE`. |
| **TC-M07-04** | P1 | POS | HR Admin (`P1`) | `/admin/approval-monitoring` (`admin_escalate_approval_step` / `admin_escalate_leave_to_hr`) | Eskalasi pengajuan yang melewati SLA atau manajer tidak aktif ke tahap HR/eskalator. | Tahap berpindah aman dengan log eskalasi teraudit; tidak menghapus histori tahap sebelumnya. |

---

## Modul 8 — Payroll, Payslip & Analytics (`M08`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M08-01** | P1 | POS | HR Admin (`P1`) | `/admin/payroll` (`admin_set_salary_component`) | Periksa/atur komponen gaji (`base_salary`, `fixed_allowance`, `meal_rate` integer IDR, tanggal efektif tanggal 1 bulan) untuk `PI-001`–`PI-004`. | Nilai integer IDR tersimpan dengan `company_id = PI-HQ`; tidak ada pemotongan pajak/BPJS/proration otomatis. |
| **TC-M08-02** | P0 | POS | HR Admin (`P1`) | `/admin/payroll` (`generate_payroll`) | Generate draft payroll untuk bulan selesai **November 2026** (`2026-11-01`) berdasarkan data historis sintetis (`seed_historical_demo.sql`). | Draft memuat 4 karyawan (`PI-001` 20 hari, `PI-002` 21 hari, `PI-003` 18 hari, `PI-004` 21 hari); rekonsiliasi manual `gross = base + fixed_allowance + (present_days × meal_rate) + overtime_pay`, `net = gross` tepat 100% sampai rupiah terakhir. |
| **TC-M08-03** | P0 | NEG | HR Admin (`P1`) | `/admin/payroll` (`generate_payroll`) | Coba generate payroll untuk **bulan berjalan** (belum selesai WITA). | Ditolak server (`MONTH_NOT_CLOSED` / `VALIDATION_FAILED`). |
| **TC-M08-04** | P0 | POS/NEG | Finance Approver (`P3`) & HR (`P1`) | `/admin/payroll` (`finalize_payroll`, `mark_payroll_paid`) | Finance Approver memfinalisasi periode Nov 2026 → ubah status simulasi pembayaran menjadi `paid` → HR mencoba ubah gaji/regenerasi Nov 2026. | Periode berubah `finalized` (snapshot imutabel); status simulasi pembayaran tercatat tanpa transfer bank nyata; upaya mutasi pasca-finalisasi ditolak `PERIOD_FINALIZED`. |
| **TC-M08-05** | P0 | POS/SEC | Employee (`P5`) & (`P6`) | `/employee/payroll` (jsPDF) | `PI-001` (`P5`) melihat slip gaji final Nov 2026 dan mengunduh PDF payslip; `PI-002` (`P6`) mencoba membaca record gaji `PI-001`. | PDF terunduh rapi (judul simulasi akademik, rincian IDR cocok 100% dengan DB, WITA); `P6` mendapat `0` baris record milik `P5`. |
| **TC-M08-06** | P0 | CONC | Finance (`P3`) & HR (`P1`) | **Controlled Local Rerun** `run_concurrency_5.ps1` (Scenario 5) | Jalankan ulang Scenario 5 secara lokal terkontrol (setelah izin pemilik) dengan query observer 64-bit `(classid, objid)`. | Log merekam `company_id`, `month_start = 2026-09-01`, `calc_hash`, `expected_classid/objid`, `observed_classid/objid`, **`matches_canonical_payroll_key = t`**, `S1 = finalized`, `S2 = ERROR: PERIOD_FINALIZED`. |
| **TC-M08-07** | P1 | POS | HR Admin (`P1`) | `/admin/analytics`, `/admin/workforce-analytics`, `/admin/data` (`run_etl_refresh`, CSV export) | Jalankan refresh ETL idempoten 2×, bandingkan KPI People Analytics & Workforce Analytics terhadap SQL DB nyata, dan uji ekspor CSV (termasuk sanitasi formula CSV injection `=`, `+`, `-`, `@`). | KPI 100% cocok dengan query DB nyata (nol angka mock); ETL idempoten; sel CSV berbahaya ter-escape aman. |

---

## Modul 9 — RBAC & Delegation (`M09`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M09-01** | P0 | POS/SEC | Super Admin (`P0`) / HR (`P1`) | `/admin/access-control` (`admin_assign_user_role`, `get_my_permissions`) | Tetapkan role `finance_approver` (`P3`) dan `department_manager` (`P4` scope `ENG`) pada `PI-HQ`; login sebagai masing-masing akun dan periksa sidebar dinamis + akses URL langsung. | Sidebar hanya menampilkan menu sesuai permission; akses URL tak berwenang (mis. `P3` buka `/admin/employees` atau `/admin/documents`) menampilkan halaman `/403`. |
| **TC-M09-02** | P0 | SEC | Finance Approver (`P3`) | `/admin/payroll`, `/admin/data`, Direct PostgREST | Sebagai `P3` (`finance_approver`), uji: (a) baca tabel `employees`, `employee_documents`, `attendances`, `salary_components` karyawan lain via REST/Supabase client; (b) buka `/admin/data` untuk ekspor laporan. | (a) Seluruh query PII & `salary_components` karyawan lain mengembalikan **`0` baris** (`DEF-G9.3-13`); (b) `/admin/data` hanya mengizinkan laporan `payroll_final` CSV; (c) tetap dapat meninjau & memfinalisasi `payroll_periods`/`payroll_records`. |
| **TC-M09-03** | P0 | POS | Dept Manager (`P4`) & Delegate (`P6`) | `/admin/access-control`, `/employee/approvals` (`admin_create_permission_delegation`) | `P4` mendelegasikan `leave.approve` (scope `ENG`) ke `P6` pada rentang aktif → `P6` membuka `/employee/approvals` dan memproses pengajuan karyawan `ENG` (`PI-001`). | `P6` melihat antrean terdelegasi khusus departemen `ENG` dan dapat memproses keputusan dengan `acting_as`/audit delegasi tercatat di `rbac_audit_logs` & `approval_step_decisions`. |
| **TC-M09-04** | P0 | SEC | Delegate (`P6`) & Manager (`P4`) | `/admin/access-control`, `/employee/approvals` (`admin_revoke_permission_delegation`) | Uji 4 larangan delegasi: (a) delegasi kedaluwarsa (`valid_until < now()`), (b) delegasi yang sudah direvoke, (c) *self-delegation* atau *re-delegation* oleh penerima, (d) perluasan scope ke departemen lain (`OPS`/`FIN`). | Keempatnya ditolak PostgreSQL (`FORBIDDEN` / `VALIDATION_FAILED`); akses delegasi berhenti seketika saat expired/revoked. |
| **TC-M09-05** | P0 | SEC | Employee (`P5`) | Direct RPC (`admin_assign_user_role`) | Karyawan biasa mencoba menaikkan role sendiri ke `super_admin` atau `company_admin`. | Ditolak `FORBIDDEN`; `rbac_audit_logs` tidak mencatat eskalasi berhasil. |

---

## Modul 10 — Multi-Company Isolation (`M10`)

| ID | Prio | Tipe | Persona | Rute UI / RPC | Langkah Uji Ringkas | Hasil yang Diharapkan |
|---|---|---|---|---|---|---|
| **TC-M10-01** | P0 | POS/ISO | Super Admin (`P0`) | `/admin/companies` (`admin_upsert_company_group`, `admin_upsert_company`, `admin_manage_company_membership`) | Buat grup uji `GRP-E2E` dan Company B `PI-SG` (`SGD`, `Asia/Singapore`), tambahkan membership `P7` (`company_admin` Co B), `P8` (employee Co B), dan `P9` (dual-company admin). | Company B tercipta dengan `company_configs` dan **otomatis memiliki 3 jenis izin standar** (`annual_leave`, `sick`, `permission`) ber-UUID berbeda dari `PI-HQ` (`DEF-G9.3-20`). |
| **TC-M10-02** | P0 | ISO | Dual Admin (`P9`) | AppShell Company Switcher (`switch_active_company`) | Berpindah dari `PI-HQ` ke `PI-SG` lalu kembali ke `PI-HQ` pada halaman Employees, Payroll, dan Leaves. | Data langsung berubah ke tenant aktif tanpa stale cache; `P7` (hanya anggota `PI-SG`) yang mencoba memanggil `switch_active_company(PI-HQ)` ditolak `FORBIDDEN`. |
| **TC-M10-03** | P0 | ISO | Co B Admin (`P7`) & Co A Admin (`P1`) | `/admin/employees`, `/admin/payroll`, `/admin/leaves`, Direct PostgREST | `P7` mencoba membaca/mengubah karyawan, gaji, absensi, dokumen, atau approval milik `PI-HQ` (dan sebaliknya `P1` terhadap `PI-SG`). | Semua query lintas perusahaan mengembalikan `0` baris; semua RPC mutasi lintas perusahaan ditolak `FORBIDDEN` / `CROSS_COMPANY_FORBIDDEN`. |
| **TC-M10-04** | P0 | ISO | Co B Employee (`P8`) & Co B Admin (`P7`) | `/employee/leaves`, `/admin/leave-management`, `/admin/organization`, `/admin/workforce-scheduling` | (a) `P8` ajukan dan resubmit izin standar `'permission'`; (b) `P8` coba pakai kode cuti kustom yang hanya ada di `PI-HQ`; (c) `P7` buat kode identik dengan `PI-HQ` (`SH-PAGI`, `BU-OPS`, `BR-HQ`, `JG-L1`, `JP-ENG`, `pol_std` → versi 1). | (a) Terikat ketat ke `leave_types.id` milik `PI-SG`; (b) ditolak `VALIDATION_FAILED`; (c) seluruh kode identik lintas perusahaan sukses (`leave_policies` mulai dari `version = 1`), sementara duplikat dalam `PI-SG` ditolak (`DEF-G9.3-20`, `DEF-G9.3-21`). |
| **TC-M10-05** | P0 | ISO | Co A Admin (`P1`) & Co B Admin (`P7`) | `/admin/payroll` (`finalize_payroll`, `admin_set_salary_component`) | Finalisasi payroll Nov 2026 di `PI-SG`, lalu ubah komponen gaji / buat lembur Nov 2026 di `PI-HQ` (yang masih draft). | `PI-HQ` **tidak** terblokir `PERIOD_FINALIZED` oleh finalisasi `PI-SG` (`DEF-G9.3-15`). |
| **TC-M10-06** | P0 | ISO | Super Admin (`P0`), Group Admin (`P9`), Non-Payroll Role (`P4`) | `/admin/group-dashboard` (`get_group_dashboard`) | (a) `P4` (tanpa hak payroll) membuka Group Dashboard; (b) `P4`/`P7` mencoba memalsukan `p_group_id` milik grup lain. | (a) `finalized_payroll_net` tampil ter-masking (`NULL`) dan `payroll_by_currency` kosong; (b) `p_group_id` tak berwenang ditolak `FORBIDDEN`. |
| **TC-M10-07** | P0 | ISO | Super Admin (`P0`) & Co B Employee (`P8`) | `/admin/companies` (`admin_upsert_company`) | (a) Coba nonaktifkan default `PI-HQ`; (b) Nonaktifkan `PI-SG` → coba login/ajukan izin sebagai `P8` → reaktivasi `PI-SG` oleh `P0`. | (a) `PI-HQ` dilindungi (`VALIDATION_FAILED`); (b) saat `PI-SG` nonaktif, `active_company_id` dikosongkan dan aksi `P8` ditolak `FORBIDDEN`; setelah reaktivasi oleh `P0`, akses `P7`/`P8` pulih tanpa deadlock. |
| **TC-M10-08** | P0 | SEC | SQL / Direct DB Check | DB Constraints & Triggers (`0024`) | Verifikasi bahwa upaya sisipan lintas perusahaan pada `attendances.office_id`, `attendances.department_id`, `leave_requests.leave_type_id`, dan `attendance_daily_facts.(company_id, leave_type)` selalu ditolak. | Ditolak oleh trigger `CROSS_COMPANY_FORBIDDEN` dan/atau composite FK `23503` (`DEF-G9.3-22`). |

---

## Ringkasan Distribusi Skenario G15

| Modul | Jumlah TC | P0 | P1 | P2 |
|---|---|---|---|---|
| M01 Employee Management & ESS | 5 | 3 | 2 | 0 |
| M02 Organization Structure | 4 | 1 | 3 | 0 |
| M03 Attendance & GPS | 5 | 3 | 2 | 0 |
| M04 Scheduling | 4 | 0 | 4 | 0 |
| M05 Leave Management | 5 | 2 | 3 | 0 |
| M06 Overtime | 3 | 1 | 2 | 0 |
| M07 Approval Engine | 4 | 2 | 2 | 0 |
| M08 Payroll, Payslip & Analytics | 7 | 5 | 2 | 0 |
| M09 RBAC & Delegation | 5 | 5 | 0 | 0 |
| M10 Multi-Company Isolation | 8 | 8 | 0 | 0 |
| **Total** | **50** | **30** | **20** | **0** |
