# PeopleInsight Enterprise HRIS — G15.2 Attendance & GPS E2E Report

> **Tanggal & Waktu Eksekusi:** 20 Desember 2026, ~20:28–20:44 WITA (`+08:00`)  
> **Lingkungan Uji:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024` (`24/24`)  
> **Status Paket G15.2:** **`PARTIAL / BLOCKED`** — Seluruh alur check-in, check-out, validasi GPS/geofence server, status absensi, koreksi absensi (submit/return/resubmit/approve/reject/cancel), dan konkurensi lulus **`PASS AUTHENTICATED` / `PASS LIVE DATABASE`**, **NAMUN** ditemukan 1 cacat **P1 (`DEF-G15A-03`)** pada RPC baca riwayat `get_attendance_correction_logs` (`SQLSTATE 42702`) serta uji browser UI berstatus **`BLOCKED`** (Chrome `DevToolsActivePort` tidak aktif).

---

## 1. Verifikasi Ulang Baseline Aktual

| Metrik Baseline | Nilai Aktual Terverifikasi Live | Status |
|---|---|---|
| Migrasi diterapkan (`0001`–`0024`) | `24/24` | `PASS LIVE DATABASE` |
| Tabel `public` dengan RLS aktif | `52/52` | `PASS LIVE DATABASE` |
| Fungsi `SECURITY DEFINER` dengan `search_path` kosong | `145/145` | `PASS LIVE DATABASE` |
| Perusahaan & Akun Lokal | `2` (`PI-HQ`, `PI-SG`) · `9` akun uji (`P0`–`P9`) · `7` karyawan | `PASS LIVE DATABASE` |
| SQL Acceptance Absensi & Koreksi (`g3_rls`, `g8_attendance_corrections`, `g8_workforce_analytics`) | `3/3 PASS` *(setelah perbaikan fixture P2 `DEF-G15A-01`)* | `PASS LIVE DATABASE` |

---

## 2. Hasil Pengujian G15.2 Per Area (Authenticated Live JWT — Tanpa `service_role` Bypass)

### A. Employee Check-in

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Check-in valid dalam radius + zona waktu WITA | `P6` (`PI-002`, shift `SH-E2E-EVE`) & `P5` (`PI-001`, shift `SH-E2E-REG`) | `work_date = 2026-12-20` (WITA), `in_distance_m = 0 m`, `company_id = PI-HQ`, foto tersimpan di bucket privat `attendance-photos` (`<uid>/e2e-*.jpg`) | **`PASS AUTHENTICATED`** |
| Check-in karyawan `PI-SG` terhadap kantor `PI-SG` | `P8` (`SG-001`, shift `SH-E2E-REG` `PI-SG`) | Berhasil di koordinat Singapura (`1.352083, 103.819836`, jarak `0 m`, `company_id = PI-SG`) | **`PASS AUTHENTICATED`** |
| Check-in ganda di hari WITA yang sama | `P5` (`PI-001`) | Ditolak server: `ALREADY_CHECKED_IN` (juga lulus 2-sesi paralel `C1` pada `P3`: `1` baris akhir) | **`PASS AUTHENTICATED`** |
| Check-in untuk karyawan lain / manipulasi identitas | `P5` (`PI-001`) | `record_check_in` tidak menerima `p_employee_id` (identitas diturunkan 100% dari `auth.uid()`); path foto milik `P6` (`<P6_uid>/forged.jpg`) ditolak server: `FORBIDDEN: Path foto bukan milik Anda.` | **`PASS AUTHENTICATED`** |
| Check-in hari libur / tanpa jadwal Minggu | `P8` (tanpa jadwal Minggu) & `P4` (`is_day_off = true`) | Masing-masing ditolak server: `NOT_WORKDAY` dan `DAY_OFF_SCHEDULED: Hari ini merupakan jadwal libur Anda.` | **`PASS AUTHENTICATED`** |

### B. Employee Check-out

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Check-out valid setelah check-in + hitung durasi kerja | `P5` (`PI-001`), `P6` (`PI-002`), `P3` (`PI-004`) | `check_out_at` tercatat server WITA, `worked_minutes >= 0` terhitung otomatis | **`PASS AUTHENTICATED`** |
| Check-out tanpa check-in sebelumnya | `P6` (`PI-002`) | Ditolak server: `NO_CHECK_IN` | **`PASS AUTHENTICATED`** |
| Check-out ganda di hari yang sama | `P5` & 2-sesi paralel `C2` (`P3`) | Ditolak server: `ALREADY_CHECKED_OUT` | **`PASS AUTHENTICATED`** |
| Penggunaan ulang foto check-in pada check-out | `P5` (`PI-001`) | Ditolak server: `UPLOAD_INVALID: Foto sudah digunakan pada transaksi lain.` | **`PASS AUTHENTICATED`** |
| Check-out lintas tengah malam (shift overnight `22:00–06:00`) | SQL `g8_scheduling_acceptance.sql` & `g8_attendance_corrections_acceptance.sql` | Terverifikasi pada skrip SQL live (`record_check_out` mengenali `work_date = today - 1` dalam jendela `+12 jam` dari `scheduled_end_at`) | **`PASS LIVE DATABASE`** |

### C. Attendance Status

| Status | Bukti Aktual Live | Status |
|---|---|---|
| **Present** & **Late** | `P6` (`late_minutes = 0`), `P5` (`late_minutes = 711m`), Nov 2026 (`present_count = 80`, `late_arrivals = 8` via `get_workforce_analytics` & `attendance_daily_facts`) | **`PASS AUTHENTICATED`** |
| **Sedang bekerja** | Teramati pada baris `attendances` pasca check-in sebelum check-out (`check_out_at IS NULL`) | **`PASS AUTHENTICATED`** |
| **Absent** & **Incomplete Attendance** | Terverifikasi live pada `refresh_attendance_facts('2026-11-01', '2026-12-20')` (`156` baris: `absences = 4`, `is_incomplete = true` pada `PI-002` hari ke-18 Nov 2026) | **`PASS AUTHENTICATED`** |
| **On Leave (`leave`)** | Terverifikasi pada `g5_rls_acceptance.sql` & `g7_leave_policy_acceptance.sql`; untuk cuti masa depan `2026-12-22..23`, `refresh_attendance_facts` secara sah menolak tanggal `> today_wita()` (`VALIDATION_FAILED`) | **`PASS LIVE DATABASE`** |
| **Early Leave (`early_departures`)** | Dihitung pada RPC `get_workforce_analytics` (`early_departures = 0` untuk Nov 2026; terverifikasi positif di `g8_workforce_analytics_acceptance.sql`) | **`PASS AUTHENTICATED`** |

### D. GPS & Location Security (100% Validasi Server PostgreSQL)

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Lokasi di dalam radius kantor (`<= 100 m` HQ / `<= 150 m` SG) | `P5`, `P6`, `P8` | Lolos (`in_distance_m = 0 m`) | **`PASS AUTHENTICATED`** |
| Lokasi di luar radius (`-5.16, 119.45` > 2 km) | `P5` | Ditolak server: `OUTSIDE_RADIUS` | **`PASS AUTHENTICATED`** |
| GPS tidak akurat (`accuracy_m = 120 > 50`) | `P5` | Ditolak server: `GPS_INACCURATE` | **`PASS AUTHENTICATED`** |
| GPS tidak tersedia (`lat = null, lng = null`) | `P5` | Ditolak server: `VALIDATION_FAILED: Koordinat lokasi tidak valid.` | **`PASS AUTHENTICATED`** |
| Koordinat tidak valid (`lat = 95.5, lng = 210.0`) | `P5` | Ditolak server: `VALIDATION_FAILED: Koordinat lokasi tidak valid.` | **`PASS AUTHENTICATED`** |
| Lokasi kantor perusahaan lain (`P8` `PI-SG` memakai koordinat `PI-HQ`) | `P8` (`SG-001`) | Ditolak server: `OUTSIDE_RADIUS` (server hanya mengambil `office_locations` milik `PI-SG`) | **`PASS AUTHENTICATED`** |
| Penyisipan FK lintas perusahaan `attendances.office_id` | `g14_1_security_regression.sql` TEST 13 | Ditolak trigger `trg_02_attendances_same_company`: `CROSS_COMPANY_FORBIDDEN` + composite FK `attendances_company_office_fkey` | **`PASS LIVE DATABASE`** |

### E. Attendance Correction

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Batas kebijakan 7 hari ke belakang (`2026-12-07`) | `P5` | Ditolak server: `VALIDATION_FAILED: Batas pengajuan koreksi maksimal 7 hari ke belakang.` | **`PASS AUTHENTICATED`** |
| Submit (`both_times` + `SAMPLE` PNG) → Return (`P4`) → Resubmit (`P5`) → Approve (`P4`) → Approve Final (`P1`) | `P5`, `P4`, `P1` | `attendances` `2026-12-14` tercipta (`is_corrected = true`, `worked_minutes = 550m`); `5` baris histori append-only tersimpan di `attendance_correction_logs` (`submitted → returned → resubmitted → approved → applied`) | **`PASS AUTHENTICATED`** |
| Anti-self-approval & anti-keputusan ganda | `P5`, `P1` | Self-approval ditolak `FORBIDDEN`; approval ganda ditolak `INVALID_STATUS` | **`PASS AUTHENTICATED`** |
| Penolakan manajer (`2026-12-15`) & pembatalan karyawan (`2026-12-16`) | `P4`, `P5` | Status berakhir `rejected` dan `cancelled` | **`PASS AUTHENTICATED`** |
| **Baca riwayat via RPC `get_attendance_correction_logs(uuid)`** | `P5` (`PI-001`) | **GAGAL `SQLSTATE 42702: column reference "id" is ambiguous`** (`WHERE id = p_correction_id` bertabrakan dengan variabel OUT `id` dari `RETURNS TABLE(id uuid, ...)`). Dicatat sebagai **`DEF-G15A-03` (P1)** dengan proposal migrasi `0025` di [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md). | **`FAIL LIVE DATABASE`** |

---

## 3. Uji Browser UI & Visual QA (Section 8)

- **Status:** **`BLOCKED`** — Subagent browser gagal terhubung ke `chrome_devtools` karena Chrome lokal tidak sedang berjalan dengan remote debugging (`ENOENT: C:\Users\angga\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`). Server dev Vite lokal sudah dihentikan bersih.
- **Unit Test Mocked Frontend:** `21/21` file / `101/101` tes lulus (`PASS MOCKED UNIT TEST`, terpisah dari bukti live di atas).
