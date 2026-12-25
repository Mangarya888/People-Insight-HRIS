# PeopleInsight Enterprise HRIS — G15-A.1 Database Remediation Report

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:08–21:15 WITA)  
> **Lingkungan:** PostgreSQL `17.12` Lokal (`127.0.0.1:54322`) · Supabase Lokal (`http://127.0.0.1:54321`) · Docker Context `desktop-linux` · `linked_project = null` · Rp0  
> **Status Subtask G15-A.1:** **`CLOSED — PASS LIVE DATABASE & PASS AUTHENTICATED`** (`DEF-G15A-03` & `DEF-G15A-04` tertutup 100%).

---

## 1. Ringkasan Remediasi

| Defect | Fungsi Target | Akar Masalah (`0014`) | File Migrasi Aditif | Status |
|---|---|---|---|---|
| **DEF-G15A-03** (P1) | `public.get_attendance_correction_logs(p_correction_id uuid)` | `WHERE id = p_correction_id` bentrok dengan variabel OUT `id` dari `RETURNS TABLE(id uuid, ...)` (`SQLSTATE 42702`), plus belum ada penjagaan eksplisit `can_access_company(v_req.company_id)`. | `supabase/migrations/0025_g15a_fix_approval_log_rpc_ambiguity.sql` | **`CLOSED`** |
| **DEF-G15A-04** (P1) | `public.get_overtime_approval_logs(p_overtime_id uuid)` | `WHERE id = p_overtime_id` bentrok dengan variabel OUT `id` dari `RETURNS TABLE(id uuid, ...)` (`SQLSTATE 42702`), plus belum ada penjagaan eksplisit `can_access_company(v_req.company_id)`. | `supabase/migrations/0025_g15a_fix_approval_log_rpc_ambiguity.sql` | **`CLOSED`** |

Migrasi `0001`–`0024` **tidak diubah**. `0025` menggunakan `CREATE OR REPLACE FUNCTION` tanpa `DROP FUNCTION`, menjaga 100% signature, parameter, `RETURNS TABLE`, `STABLE SECURITY DEFINER`, `SET search_path = ''`, dan `GRANT`/`REVOKE`.

---

## 2. Perbandingan Definisi Lama (`0014`) vs Baru (`0025`) & Diff

### A. `public.get_attendance_correction_logs(p_correction_id uuid)`

```diff
   IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 
-  SELECT * INTO v_req FROM public.attendance_correction_requests WHERE id = p_correction_id;
+  SELECT * INTO v_req
+  FROM public.attendance_correction_requests acr
+  WHERE acr.id = p_correction_id;
+
   IF v_req.id IS NULL THEN
     RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan koreksi tidak ditemukan.';
   END IF;
+
+  IF NOT public.can_access_company(v_req.company_id) THEN
+    RAISE EXCEPTION 'FORBIDDEN';
+  END IF;
```

### B. `public.get_overtime_approval_logs(p_overtime_id uuid)`

```diff
   IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 
-  SELECT * INTO v_req FROM public.overtime_requests WHERE id = p_overtime_id;
+  SELECT * INTO v_req
+  FROM public.overtime_requests o
+  WHERE o.id = p_overtime_id;
+
   IF v_req.id IS NULL THEN
     RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan lembur tidak ditemukan.';
   END IF;
+
+  IF NOT public.can_access_company(v_req.company_id) THEN
+    RAISE EXCEPTION 'FORBIDDEN';
+  END IF;
```

---

## 3. Analisis Perubahan Keamanan

1. **Pengetatan (Bukan Pelemahan):** Penambahan `IF NOT public.can_access_company(v_req.company_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;` menambatkan batas tenant langsung ke `v_req.company_id` yang diturunkan dari baris tervalidasi di database (`NOT NULL`), sehingga bahkan pengguna lintas perusahaan atau dari perusahaan non-aktif ditolak seketika sebelum evaluasi izin lanjutan.
2. **Kompatibilitas Permission Dipertahankan 100%:**
   - `get_attendance_correction_logs`: tetap mensyaratkan pemilik aktif (`v_req.employee_id = v_emp_id`), manajer/delegasi (`can_act_as_assigned_manager('attendance.approve'|'attendance.manage', ...)`), atau HR (`has_employee_permission('attendance.manage', ...)`). `finance_approver` (`P3`) tetap ditolak `FORBIDDEN`.
   - `get_overtime_approval_logs`: tetap mensyaratkan pemilik aktif, manajer/delegasi (`overtime.approve`), atau aktor berizin `overtime.view` + (`attendance.manage` atau `payroll.view`).
3. **Verifikasi Katalog `pg_proc` Pasca-Penerapan (`PASS LIVE DATABASE`):**
   - `total_migrations = 25` (`0001`–`0025`).
   - Eksekusi 2× berturut-turut (`0025`) lulus tanpa error (**100% idempoten**).
   - `prosecdef = true`, `proconfig = {"search_path=\"\""}` pada kedua fungsi (`145/145` fungsi `SECURITY DEFINER` bersih).
   - `proacl` identik: `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon_exec = f`, `public_exec = f`, `auth_exec = t`).

---

## 4. Bukti Verifikasi Live (`16/16 PASS AUTHENTICATED` + `2/2` SQL Acceptance)

Pengujian dijalankan langsung melalui JWT `authenticated` nyata (`ANON_KEY`, nol `service_role` bypass) pada `http://127.0.0.1:54321`:

| RPC | Persona & Peran | Hasil Aktual Live | Klasifikasi Bukti |
|---|---|---|---|
| `get_attendance_correction_logs` | `P5` (Owner `PI-001`) | `3` baris (`submitted → approved → applied`) & `5` baris pada `2026-12-14` | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | `P4` (Manager `ENG`) | `3` baris | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | `P1` (HR `PI-HQ`) | `3` baris | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | `P3` (`finance_approver`) | Ditolak `FORBIDDEN` (isolasi PII absensi terjaga) | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | `P6` (Karyawan `PI-HQ` lain) | Ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | `P7` (`PI-SG` Admin) & `P8` (`PI-SG` Emp) | Ditolak `FORBIDDEN` (lintas perusahaan diblokir) | **`PASS AUTHENTICATED`** |
| `get_attendance_correction_logs` | UUID tidak ada (`...0999`) | Ditolak `VALIDATION_FAILED` | **`PASS AUTHENTICATED`** |
| `get_overtime_approval_logs` | `P5` (Owner), `P4` (Manager), `P1` (HR), `P3` (Finance `payroll.view`+`overtime.view`) | `5` baris (`submitted → returned → resubmitted → approved → approved`) | **`PASS AUTHENTICATED`** |
| `get_overtime_approval_logs` | `P6` (Karyawan `PI-HQ` lain) | Ditolak `FORBIDDEN` | **`PASS AUTHENTICATED`** |
| `get_overtime_approval_logs` | `P7` (`PI-SG` Admin) & `P8` (`PI-SG` Emp) | Ditolak `FORBIDDEN` (lintas perusahaan diblokir) | **`PASS AUTHENTICATED`** |
| `get_overtime_approval_logs` | UUID tidak ada (`...0999`) | Ditolak `VALIDATION_FAILED` | **`PASS AUTHENTICATED`** |

Assertion regresi langsung juga ditambahkan pada `supabase/tests/g8_attendance_corrections_acceptance.sql` dan `supabase/tests/g8_overtime_acceptance.sql`, dan keduanya lulus **`PASS LIVE DATABASE`**.
