# G15-B.4 — Multi-Company Security Report (M10)

- **Milestone:** G15-B.4 (Batch 1 & Batch 2)
- **Lingkungan:** Lokal terisolasi (`http://127.0.0.1:54321/rest/v1`), entitas sintetis `GRP-E2E`, `PI-HQ` (`00000000-0000-4000-8000-000000000010`), `PI-SG` (`535ee645-5f93-4c1c-9d59-d2975fbd4f8f`).
- **Metode Uji:** **HS256 JWT `role: authenticated` nyata + `ANON_KEY`** (tanpa bypass `service_role`).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.

## 1. Posture Keamanan Database (Post-`0031`)

| Kontrol | Sebelum (`0001–0029`) | Sesudah `0030` | Sesudah `0031` | Status |
|---|---:|---:|---:|---|
| Migrasi terdaftar | `29/29` | `30/30` | **`31/31`** | **PASS** |
| Tabel `public` ber-RLS aktif | `54/54` | `60/60` | **`64/64`** | **PASS** |
| Fungsi `SECURITY DEFINER` berset `search_path` aman | `160/160` | `168/168` | **`174/174`** | **PASS** |
| Bucket Storage privat (`public = false`) | `4/4` | `4/4` | **`4/4`** | **PASS** |
| Unvalidated constraints | `0` | `0` | **`0`** | **PASS** |

Seluruh RPC baru pada `0030` dan `0031` menerapkan `REVOKE ALL FROM PUBLIC, anon` dan `GRANT EXECUTE ... TO authenticated` (least privilege), ditambah guard internal `auth.uid()`, `can_access_company(...)`, dan pemeriksaan izin operasional per perusahaan.

## 2. Hasil Authenticated Checks — Batch 1 (`12/12 PASS`, Core HR & Lifecycle)

| ID | Persona | Uji | Status | Hasil Aktual |
|---|---|---|---|---|
| `SEC-01_ANON_RPC_BLOCKED` | `ANON` | `get_group_workforce_headcount` | **PASS** | HTTP `401` |
| `SEC-02_P0_GROUP_HEADCOUNT` | `P0` | Headcount lintas `PI-HQ` & `PI-SG` | **PASS** | `rows=2` |
| `SEC-03_P1_HQ_ISOLATION` | `P1` | Baca `employee_contracts` | **PASS** | `rows=5`, `all_hq=true` |
| `SEC-04_P1_SG_TRANSFER_BLOCKED` | `P1` | `preview_bulk_employee_transfer` pada `PI-SG` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `SEC-05_P4_SELF_ONLY_CONTRACTS` | `P4` | Baca `employee_contracts` | **PASS** | `rows=1` (milik sendiri) |
| `SEC-06_P4_BULK_TRANSFER_BLOCKED` | `P4` | `preview_bulk_employee_transfer` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `SEC-07_P4_OFFBOARD_BLOCKED` | `P4` | `offboard_employee_effective` terhadap `P5` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `SEC-08_P4_INVITATION_BLOCKED` | `P4` | `manage_employee_invitation` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `SEC-09_P5_NO_CROSS_EMP_READ` | `P5` | Baca dokumen & person milik `P4` | **PASS** | `docs=0`, `persons=0` |
| `SEC-10_P7_SG_ISOLATION` | `P7` | Isolasi `PI-SG` & blokir mutasi `PI-HQ` | **PASS** | `sg_rows=2`, `hq_status=400` |
| `SEC-11_P8_SG_EMP_SELF_ONLY` | `P8` | Baca `employee_contracts` | **PASS** | `rows=1` (`PI-SG` sendiri) |
| `SEC-12_P9_DUAL_AND_TAMPER_BLOCKED` | `P9` | Dual-company headcount + manipulasi `employee_id` `PI-SG` di `PI-HQ` | **PASS** | `hc_rows=2`, `tamper_ok=true` (`CROSS_COMPANY_FORBIDDEN`) |

## 3. Hasil Authenticated Checks — Batch 2 (`10/10 PASS`, Attendance/GPS/Shift)

| ID | Persona | Uji | Status | Hasil Aktual |
|---|---|---|---|---|
| `B2-SEC-01_ANON_BLOCKED` | `ANON` | `reconcile_attendance_batch` | **PASS** | HTTP `401` |
| `B2-SEC-02_TIMEZONE_HQ_SG` | `P0` | `get_company_timezone` | **PASS** | `hq=Asia/Makassar`, `sg=Asia/Singapore` |
| `B2-SEC-03_P4_ADMIN_RPCS_BLOCKED` | `P4` | `reconcile_attendance_batch` & `lock_attendance_period` | **PASS** | `recon=400`, `lock=400` |
| `B2-SEC-04_CROSS_CO_OFFICE_BLOCKED` | `P4` | `validate_attendance_gps` dengan `office_id` `PI-SG` | **PASS** | HTTP `400` (`CROSS_COMPANY_FORBIDDEN`) |
| `B2-SEC-05_P1_SG_LOCK_BLOCKED` | `P1` | `lock_attendance_period` pada `PI-SG` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `B2-SEC-06_P7_HQ_RECON_BLOCKED` | `P7` | `reconcile_attendance_batch` pada `PI-HQ` | **PASS** | HTTP `400` (`FORBIDDEN`) |
| `B2-SEC-07_P5_NO_CROSS_EMP_ATT` | `P5` | Baca `attendances` milik `P4` | **PASS** | `rows=0` |
| `B2-SEC-08_P8_SG_EMP_NO_HQ_DATA` | `P8` | Baca `attendances` & `office_locations` `PI-HQ` | **PASS** | `att=0`, `off=0` |
| `B2-SEC-09_P9_CROSS_CO_OFFICE_BLOCKED` | `P9` | Dual-company manipulasi `office_id` `PI-HQ` di `PI-SG` | **PASS** | HTTP `400` (`CROSS_COMPANY_FORBIDDEN`) |
| `B2-SEC-10_CHECKIN_PHOTO_SPOOF_BLOCKED` | `P5` | `record_check_in` dengan `photo_path` milik `P4` | **PASS** | HTTP `400` (`FORBIDDEN`) |

**Total `PASS AUTHENTICATED`:** **`22/22 PASS`** (`12/12` Batch 1 + `10/10` Batch 2).
