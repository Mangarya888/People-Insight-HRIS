# PeopleInsight Enterprise HRIS — G15-A Security Regression Report

> **Tanggal & Waktu Eksekusi:** 20 Desember 2026, ~20:10–20:44 WITA (`+08:00`)  
> **Lingkungan Uji:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024` (`24/24`)  
> **Linked Project / Produksi:** `null` (100% lokal; nol koneksi ke produksi, nol akses `.env.local`, biaya Rp0)  
> **Status Keamanan G15-A:** **`PASS AUTHENTICATED` (`9/9` Blok Keamanan & `5/5` Storage RLS Negatif Lulus)** — Nol kebocoran lintas perusahaan, nol kebocoran PII ke Finance, nol eskalasi hak akses, nol bypass PostgREST. *(Catatan: status kesiapan G15-A keseluruhan tetap `PARTIAL / BLOCKED` akibat 2 cacat fungsional P1 `DEF-G15A-03`/`04` dan blokade Browser E2E `BLK-G15A-01`.)*

---

## 1. Metodologi Pengujian Keamanan

1. **Authenticated Live JWT (`PASS AUTHENTICATED`):** Seluruh pengujian 9 persona dilakukan melalui `supabase.auth.signInWithPassword()` menggunakan `ANON_KEY` lokal ke PostgREST (`http://127.0.0.1:54321/rest/v1/...`) dan Storage API (`http://127.0.0.1:54321/storage/v1/...`). **Nol `service_role` bypass** digunakan selama skenario uji.
2. **PostgreSQL Live Acceptance & Security Baseline (`PASS LIVE DATABASE`):** Verifikasi langsung katalog sistem PostgreSQL `17.12` dan eksekusi seluruh `18/18` skrip SQL acceptance (`supabase/tests/*.sql`), termasuk `g13c2_security_regression.sql` dan `g14_1_security_regression.sql`.
3. **Pemisahan Bukti:** Unit test frontend (`101/101`) dicatat terpisah sebagai `PASS MOCKED UNIT TEST` dan tidak dijadikan klaim keamanan database.

---

## 2. Baseline Integritas Keamanan Database (`0001`–`0024`)

| Kontrol Keamanan | Hasil Terverifikasi Live | Status |
|---|---|---|
| Tabel schema `public` dengan Row Level Security (`rowsecurity = true`) | **`52/52` tabel** | `PASS LIVE DATABASE` |
| Fungsi `SECURITY DEFINER` dengan `search_path = ''` eksplisit | **`145/145` fungsi** | `PASS LIVE DATABASE` |
| Policy RLS yang memanggil fungsi helper tercabut (`anon`/`authenticated`) | **`0` pelanggaran** | `PASS LIVE DATABASE` |
| Bucket Storage privat (`public = false`: `employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`) | **`4/4` bucket privat** | `PASS LIVE DATABASE` |
| Integritas Foreign Key lintas perusahaan & constraint valid | **`184/184` FK valid**, **`0` constraint tidak valid** | `PASS LIVE DATABASE` |
| Skrip SQL Acceptance & Security Regression (`supabase/tests/*.sql`) | **`18/18 PASS`** pada DB multi-company (`PI-HQ` + `PI-SG`) | `PASS LIVE DATABASE` |

---

## 3. Matriks 9 Persona Teruji (Live Authenticated JWT)

| Kode | Email Lokal | Role / RBAC & Scope | Perusahaan | Cakupan Verifikasi |
|---|---|---|---|---|
| **P0** | `super.e2e@peopleinsight.local` | Global `super_admin` (`global`) | `PI-HQ`, `PI-SG` | `get_group_dashboard`, pengelolaan multi-company |
| **P1** | `admin.e2e@peopleinsight.local` | Legacy `admin` (`PI-HQ` rank 80) | `PI-HQ` saja | HR operasional, penolakan akses `PI-SG` |
| **P3** | `emp4.e2e@peopleinsight.local` | `finance_approver` (`company: PI-HQ`) | `PI-HQ` saja | Akses payroll, isolasi ketat PII/absensi/`salary_components` lain |
| **P4** | `emp3.e2e@peopleinsight.local` | `department_manager` (`department: ENG`) | `PI-HQ` saja | Antrean bawahan `ENG`, penolakan lintas departemen `OPS`, delegasi |
| **P5** | `emp1.e2e@peopleinsight.local` | `employee_self` (`PI-001`, mgr `PI-003`) | `PI-HQ` saja | Self-service, anti-self-approval, anti-tampering, anti-direct-write |
| **P6** | `emp2.e2e@peopleinsight.local` | `employee_self` (`PI-002`, delegasi temporer) | `PI-HQ` saja | Akses delegasi aktif → dicabut, penolakan ledger karyawan lain |
| **P7** | `admin.sg.e2e@peopleinsight.local` | `company_admin` (`company: PI-SG`) | `PI-SG` saja | Master/operasional `PI-SG`, isolasi penuh terhadap `PI-HQ` |
| **P8** | `emp.sg.e2e@peopleinsight.local` | `employee_self` (`SG-001`, mgr `SG-ADM`) | `PI-SG` saja | Geofence kantor `PI-SG`, `leave_types` `PI-SG`, isolasi Storage |
| **P9** | `dual.e2e@peopleinsight.local` | `company_admin` (`PI-HQ` + `PI-SG`) | `PI-HQ` & `PI-SG` | `switch_active_company`, isolasi query per perusahaan aktif |

---

## 4. Hasil Pengujian Keamanan `SEC-01` s.d. `SEC-09` (Live Authenticated)

| ID | Kategori Keamanan | Skenario & Vektor Serangan yang Diuji | Persona | Hasil Aktual Live | Status |
|---|---|---|---|---|---|
| **SEC-01** | **Direct PostgREST API Bypass** | Percobaan `INSERT`/`UPDATE`/`DELETE` langsung ke `attendances`, `leave_requests`, `overtime_requests`, `attendance_correction_requests` tanpa RPC + baca `leave_balance_ledger` karyawan lain (`P6` → `PI-001`) | `P5`, `P6` | **`4/4` penulisan langsung ditolak** oleh RLS/privilege tabel; baca ledger lintas karyawan ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |
| **SEC-02** | **Isolasi Lintas Perusahaan (`PI-HQ` ↔ `PI-SG`)** | `P7`/`P8` (`PI-SG`) membaca 5 tabel operasional `PI-HQ` (`employees`, `attendances`, `employee_schedules`, `leave_requests`, `overtime_requests`) + 5 RPC tulis/switch lintas perusahaan (`switch_active_company`, `review_leave_request`, `review_overtime_request`, `admin_assign_employee_schedule`, `review_attendance_correction`) | `P1`, `P7`, `P8` | **`0/0/0/0/0` baris bocor** pada `SELECT` lintas perusahaan; **`5/5` RPC mutasi/switch ditolak `FORBIDDEN`** | **`PASS AUTHENTICATED`** |
| **SEC-03** | **Company Switcher & Isolasi Sesi (`P9` Dual-Company)** | `P9` (`PI-DUAL`) beralih aktif `PI-HQ` ↔ `PI-SG` melalui `switch_active_company` dan memeriksa kebocoran karyawan/operasional perusahaan non-aktif | `P9` | Saat aktif di `PI-SG`: **`otherHQ = 0`**; saat aktif di `PI-HQ`: **`otherSG = 0`**. *(Catatan UX P3 non-keamanan **`DEF-G15A-05`**: `listEmployees()` di frontend belum memfilter `.eq('company_id', activeCompanyId)` sehingga baris milik `P9` sendiri di `PI-HQ` ikut tampil melalui policy self-access `profile_id = auth.uid()`.)* | **`PASS AUTHENTICATED`** |
| **SEC-04** | **Isolasi Lintas Departemen (`ENG` vs `OPS`)** | `P4` (`department_manager` pada `ENG`) melakukan query karyawan/absensi departemen `OPS` dan membaca antrean persetujuan | `P4` | Data departemen `OPS` mengembalikan **`0` baris**; absensi bawahan `ENG` mengembalikan **`23` baris**; antrean izin bawahan mengembalikan **`3` baris** (terbatas pada bawahan sah `ENG`) | **`PASS AUTHENTICATED`** |
| **SEC-05** | **Isolasi PII & Gaji Finance Approver (`P3`)** | `P3` (`finance_approver` `PI-HQ`) mencoba membaca `employees` karyawan lain, `attendances` karyawan lain, `salary_components` karyawan lain, dan `payroll_periods` | `P3` | **`other_emps = 0`**, **`other_att = 0`**, **`other_sal = 0`** (`salary_components` karyawan lain tertutup total); akses sah **`payroll_periods = 1`** tetap berjalan | **`PASS AUTHENTICATED`** |
| **SEC-06** | **Siklus Hidup Delegasi & Anti-Eskalasi** | `P4` mendelegasikan `leave.approve` (`ENG`) ke `P6` → `P6` menyetujui cuti bawahan `P4` → uji anti-re-delegasi (`P6` mendelegasikan ulang) → uji anti-self-delegasi (`P4` ke `P4`) → pencabutan oleh `P4` → `P6` mencoba approve lagi pasca-cabut | `P4`, `P6`, `P5` | Persetujuan saat aktif **berhasil**; anti-re-delegasi **ditolak**; anti-self-delegasi **ditolak**; pasca-cabut `P6` seketika **ditolak `FORBIDDEN`** | **`PASS AUTHENTICATED`** |
| **SEC-07** | **Parameter Tampering, Self-Approval & Privilege Escalation** | (a) `P1`/`P5` memanggil `get_group_dashboard` dengan `p_group_id` palsu; (b) `P5` mencoba `self-elevation` role/assignment; (c) `P5` mengirim `p_photo_path` milik `P6` (`<P6_uid>/forged.jpg`); (d) `P5` self-approve cuti, lembur, dan koreksi absensi sendiri; (e) `P8` mengirim `leave_type` khusus `PI-HQ` (`hq_only_e2e`) dan koordinat kantor `PI-HQ` | `P1`, `P5`, `P8` | Seluruh vektor **ditolak server**: `FORBIDDEN` (group dashboard, self-elevation, forged photo path, self-approval), `VALIDATION_FAILED` (`hq_only_e2e` pada `PI-SG`), `OUTSIDE_RADIUS` (koordinat `PI-HQ` pada `PI-SG`) | **`PASS AUTHENTICATED`** |
| **SEC-08** | **Isolasi Private Storage RLS (`4/4` Bucket)** | Pengujian signed URL pemilik sah (`P5`, `P8`) dan `5` skenario akses ilegal lintas karyawan, lintas perusahaan, dan oleh `P3` (Finance) pada 4 bucket privat (`employee-documents`, `attendance-photos`, `leave-evidence`, `correction-evidence`) | `P3`, `P5`, `P6`, `P7`, `P8` | **`6/6` signed URL pemilik sah berhasil**; **`5/5` akses lintas pengguna/perusahaan/Finance ditolak** oleh Storage RLS (`Object not found`); pemakaian ulang path foto pada check-out ditolak `UPLOAD_INVALID` | **`PASS AUTHENTICATED`** |
| **SEC-09** | **Global Super Admin & Group Dashboard** | `P0` (`super_admin` global) mengakses `get_group_dashboard(p_group_id, p_company_id)` untuk konsolidasi `GRP-E2E` (`PI-HQ` + `PI-SG`) | `P0` | Berhasil membaca ringkasan grup terpisah per perusahaan & mata uang (`IDR` vs `SGD`), sedangkan aktor non-grup (`P1`, `P5`, `P7`) ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |

---

## 5. Dampak Keamanan atas Defect P1 yang Ditemukan (`DEF-G15A-03` & `DEF-G15A-04`)

- Kedua fungsi yang gagal (`public.get_attendance_correction_logs(uuid)` dan `public.get_overtime_approval_logs(uuid)`) **gagal secara aman (*fail-closed*)** dengan `SQLSTATE 42702` **sebelum mengembalikan baris apa pun** — tidak menyebabkan kebocoran data ataupun bypass otorisasi.
- Meskipun demikian, pemeriksaan langsung definisi kedua fungsi di `0014_g13c_operational_enforcement.sql` (baris `3229` dan `5109`) menunjukkan keduanya tidak ikut diperbarui pada `0017` untuk menyertakan penjagaan eksplisit `public.can_access_company(v_req.company_id)`.
- Oleh karena itu, proposal Migrasi `0025` pada [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md) menggabungkan perbaikan alias kolom (`acr.id` / `o.id`) sekaligus menambahkan penjagaan tenant `public.can_access_company(v_req.company_id)` dengan respons seragam `FORBIDDEN` (anti-existence-oracle lintas perusahaan).
