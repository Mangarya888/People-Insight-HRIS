# PeopleInsight Enterprise HRIS — G15.3 Scheduling, Leave & Overtime E2E Report

> **Tanggal & Waktu Eksekusi:** 20 Desember 2026, ~20:28–20:44 WITA (`+08:00`)  
> **Lingkungan Uji:** Supabase Lokal `http://127.0.0.1:54321` · PostgreSQL `17.12` (`127.0.0.1:54322`) · Docker Context `desktop-linux` · Migrasi `0001`–`0024` (`24/24`)  
> **Status Paket G15.3:** **`PARTIAL / BLOCKED`** — Seluruh alur bisnis inti Scheduling, Leave Management, dan Overtime lulus **`PASS AUTHENTICATED` / `PASS LIVE DATABASE`**, **NAMUN** ditemukan 1 cacat **P1 (`DEF-G15A-04`)** pada RPC baca riwayat `get_overtime_approval_logs` (`SQLSTATE 42702`) serta uji browser UI berstatus **`BLOCKED`** (Chrome `DevToolsActivePort` tidak aktif).

---

## 1. Modul A — Workforce Scheduling (`PASS AUTHENTICATED`)

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Pembuatan & pengubahan shift (`SH-E2E-REG`, `SH-E2E-EVE`, `SH-E2E-NGT` overnight) | `P1` (`PI-HQ`) | Shift dibuat, diubah (`grace_minutes 10 → 15`, `08:30–17:30`), dinonaktifkan (`is_active = false`), lalu diaktifkan kembali | **`PASS AUTHENTICATED`** |
| Kode shift identik lintas perusahaan (`SH-E2E-REG` di `PI-HQ` & `PI-SG`) | `P1` & `P7` | Keduanya berhasil dengan `company_id` terisolasi (`DEF-G9.3-21` / `0024` terbukti live) | **`PASS AUTHENTICATED`** |
| Template mingguan & generate jadwal per departemen (`ENG`) | `P1` | `TPL-E2E-WK` (7 hari: Sen–Jum kerja, Sab–Min libur) meng-generate jadwal departemen `ENG` (`2026-12-21..27`) | **`PASS AUTHENTICATED`** |
| Jadwal per cabang (*branch*) | Audit Schema/RPC | `admin_generate_schedules_from_template` mendukung scope `p_employee_id` dan `p_department_id` (tidak memiliki parameter `p_branch_id` langsung; pemetaan cabang dilakukan melalui departemen yang tertaut ke `branch_id` / penugasan karyawan) | **`PARTIAL (By Design)`** |
| Konflik jadwal (`allow_overwrite = false`), perubahan jadwal (`allow_overwrite = true`), & histori versi | `P1`, `P9` | Konflik ditolak `SCHEDULE_CONFLICT`; overwrite berhasil dan mencatat `4` baris kronologis pada `schedule_change_logs`; konkurensi 2-sesi `C6` lulus (`1` jadwal, `2` log berurutan) | **`PASS AUTHENTICATED`** |
| Karyawan tanpa jadwal vs terjadwal day-off vs terjadwal shift | `P8`, `P4`, `P6` | Tanpa jadwal Minggu → `NOT_WORKDAY`; `is_day_off = true` → `DAY_OFF_SCHEDULED`; terjadwal `SH-E2E-EVE` → check-in mengambil `shift_id` & `grace_minutes` shift secara akurat | **`PASS AUTHENTICATED`** |
| Isolasi visibilitas jadwal karyawan | `P5` (`PI-001`) | Query `employee_schedules` sebagai `P5` hanya mengembalikan baris milik `PI-001` (`0` baris karyawan/perusahaan lain) | **`PASS AUTHENTICATED`** |

---

## 2. Modul B — Leave Management (`PASS AUTHENTICATED`)

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Kebijakan cuti, penugasan, & akrual idempoten 2× | `P1` | `pol_e2e_ann` (12 hari *upfront_annual*, `allow_carry_forward = true`, `max_cf = 5`, expiry 3 bln) ditugaskan ke `PI-001`; `admin_run_leave_accrual` run 1 `created >= 1` (`12.00` hari), run 2 `created = 0` | **`PASS AUTHENTICATED`** |
| Validasi akhir pekan, bukti wajib `sick`, saldo kurang, & tanggal bertabrakan | `P5` | Akhir pekan saja → `VALIDATION_FAILED`; `sick` tanpa lampiran → `VALIDATION_FAILED`; 15 hari > saldo 12 → `INSUFFICIENT_LEAVE_BALANCE`; tabrakan tanggal → `LEAVE_CONFLICT` | **`PASS AUTHENTICATED`** |
| Alur penuh `annual_leave` (`2026-12-22..23`, 2 hari kerja): submit → return → resubmit → approve (`P4`) → approve final (`P1`) | `P5`, `P4`, `P1` | `deducted_working_days = 2`, saldo turun tepat **`12.00 → 10.00`** (FEFO), anti-self-approval (`FORBIDDEN`), anti-double-approval (`INVALID_STATUS`), `get_leave_approval_logs` mengembalikan **`5` baris** append-only lengkap | **`PASS AUTHENTICATED`** |
| Pengajuan berurutan `sick` (lampiran `SAMPLE` PDF) → reject (`P4`) & `permission` → cancel (`P5`) | `P5`, `P4` | `sick` berakhir `rejected`; `permission` berakhir `cancelled`; saldo cuti tahunan tidak berkurang | **`PASS AUTHENTICATED`** |
| Carry-forward (`2026 → 2027`) idempoten 2×, expired balance, & histori ledger | `P1` | Run 1 `cf = {"expired":1,"skipped":0,"transferred":1}` (5 hari dipindah, 5 hari kedaluwarsa), run 2 `transferred = 0`; `admin_expire_leave_balances('2027-04-05')` → `expired_lots = 1`; `get_employee_leave_ledger` mengembalikan **`6` baris** imutabel | **`PASS AUTHENTICATED`** |
| Proteksi saldo negatif & pengurangan ganda di bawah konkurensi | `P1`, `P9` (`C3`, `C4`, `C5`) | `C3` tabrakan paralel (`LEAVE_CONFLICT`), `C4` approval paralel (`INVALID_STATUS`), `C5` 2 pengajuan 3 hari memperebutkan 5 hari (`S1 approved`, `S2 INSUFFICIENT_LEAVE_BALANCE`, nol saldo negatif) | **`PASS LIVE DATABASE`** |
| Isolasi `leave_types` lintas perusahaan & akses saldo di luar scope | `P8` (`PI-SG`), `P6` (`PI-002`) | `P8` submit `'permission'` terikat ke UUID `leave_types` milik `PI-SG`; `P8` memakai kode khusus `PI-HQ` (`hq_only_e2e`) ditolak `VALIDATION_FAILED`; `P6` membaca ledger `PI-001` ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |

---

## 3. Modul C — Overtime Management (`PARTIAL` — 1 Defect P1 pada RPC Baca Log)

| Kasus Uji | Persona | Bukti Aktual Live | Status |
|---|---|---|---|
| Submit lembur (`2026-12-17 17:00–19:30` WITA = 150 mnt), overlap, & anti-self-approval | `P5` | `create_overtime_request` sukses (`stage = manager`); lembur tumpang tindih (`18:00–20:00`) ditolak `OVERTIME_OVERLAP` (juga lulus 2-sesi paralel `C7`); self-approval ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |
| Return (`P4`) → Resubmit (`P5`) → Approve (`P4`) → Approve Final (`P1`) & hitung kompensasi | `P5`, `P4`, `P1` | `approved_minutes = 150`, `calculated_amount = Rp195.087` (integer IDR sesuai formula PP 35: 1 jam × 1,5 + 1,5 jam × 2,0 × `base/173`) | **`PASS AUTHENTICATED`** |
| Validasi lembur tanpa absensi valid (`2026-12-18`), rejection (`P1`), & cancellation (`P5`) | `P5`, `P4`, `P1` | Approval lembur tanpa absensi ditolak `OVERTIME_UNVERIFIED`; rejection berakhir `rejected`; cancel `2026-12-16` berakhir `cancelled` | **`PASS AUTHENTICATED`** |
| Integrasi Payroll & anti-pembayaran ganda | `P1` + `g8_overtime_acceptance.sql` | `generate_payroll('2026-11-01')` 2× idempoten menghasilkan total draft tepat **`Rp28.100.000`** (`4` karyawan); integrasi `overtime_auto` + `is_locked_in_payroll = true` pasca-finalisasi terverifikasi live pada `g8_overtime_acceptance.sql` | **`PASS LIVE DATABASE`** |
| Penolakan lintas perusahaan pada review lembur | `P7` (`PI-SG`) | `P7` mencoba meninjau lembur `PI-001` (`PI-HQ`) ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |
| **Baca riwayat via RPC `get_overtime_approval_logs(uuid)`** | `P5` (`PI-001`) | **GAGAL `SQLSTATE 42702: column reference "id" is ambiguous`** (`WHERE id = p_overtime_id` bertabrakan dengan variabel OUT `id` dari `RETURNS TABLE(id uuid, ...)`). Dicatat sebagai **`DEF-G15A-04` (P1)** dengan proposal migrasi `0025` di [G15_A_DEFECT_REGISTER.md](G15_A_DEFECT_REGISTER.md). | **`FAIL LIVE DATABASE`** |

---

## 4. Uji Browser UI & Visual QA (Section 8)

- **Status:** **`BLOCKED`** — `chrome_devtools` tidak dapat terhubung ke Chrome (`ENOENT: DevToolsActivePort`).
- **Unit Test Mocked Frontend:** `21/21` file / `101/101` tes lulus (`PASS MOCKED UNIT TEST`).
