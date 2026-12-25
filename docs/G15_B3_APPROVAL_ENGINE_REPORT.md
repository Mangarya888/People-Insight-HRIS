# G15-B.3 — Laporan Engine Approval Enterprise

- **Tanggal:** 2026-12-21
- **Lingkungan:** Lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322`)
- **Migrasi:** `0029_g15b3_rbac_delegation_approval_hardening.sql`

## Cakupan Engine yang Diverifikasi
- **Routing:** Sequential, Parallel `ALL` (AND), Parallel `ANY` (OR), `solid_manager`, `department_head` (`skip_if_unassigned`), `hr`, `finance`, `specific_role`, `specific_employee`.
- **Lifecycle:** Draft → Submit → Pending → Approve / Reject / Return → Resubmit / Cancel → Escalation → Completed.
- **Integrasi Modul:** Leave Management (sinkronisasi saldo G7), Overtime (kalkulasi G8), Attendance Corrections (apply G8), Payroll Periods (proteksi finalisasi).
- **Audit & Notifikasi:** Tabel baru `public.notifications` (`dedupe_key UNIQUE`, `REVOKE` direct write dari `authenticated`), kolom `previous_status` & `new_status` pada `approval_step_decisions`, dan komponen `NotificationBell` di `AppShell`.

## Defect Terkait (CLOSED)
- **`DEF-G15B3-03` (P0):** `resubmit_*`/`cancel_*` sebelumnya gagal dengan `USE_APPROVAL_ENGINE`; final approval kini mengeksekusi parity G7/G8.
- **`DEF-G15B3-05` (P1):** Tabel `public.notifications`, `emit_notification`, RPC read/mark-read, dan `NotificationBell`.
- **`DEF-G15B3-06` (P1):** Kolom `previous_status` & `new_status` pada `approval_step_decisions`.
- **`DEF-G15B3-07` (P1):** Guard aktor berbeda untuk parallel `ALL`, `department_head` `skip_if_unassigned`, serta selector scope/karyawan/eskalasi pada `AdminApprovalWorkflowsPage`.
- **`DEF-G15B3-09` (P1):** Akses pre-decision `get_approval_instance_history`, filter departemen `get_approval_monitoring_v2`, tab `Riwayat Keputusan` (`get_my_approval_history`), dan penghapusan duplikat `WITA WITA`.
- **`DEF-G15B3-11` (P2):** 4 composite index performa.
- **`DEF-G15B3-12` (P0):** Perbaikan crash `SQLSTATE 42703` (`hr_reviewed_by`/`hr_note` → `reviewed_by`/`reviewed_at`/`review_note`) di `process_approval_action`.
- **`DEF-G15B3-13` (P1):** Perbaikan presedensi workflow global vs company (`NULLS FIRST` → `COALESCE(w.company_id = v_entity_company_id, false) DESC`).
- **`DEF-G15B3-14` (P1):** Penyelarasan `AdminLeavesPage` untuk `approval_instance_id` serta penambahan tab `Inbox Persetujuan Saya` & `Riwayat Keputusan` pada `AdminApprovalMonitoringPage`.

## Benchmark (`EXPLAIN (ANALYZE, BUFFERS)`)
- `get_my_approval_inbox()`: `8.468 ms` → `2.601 ms` (**-69.3% / 3.25×**).
- `get_approval_monitoring` → `get_approval_monitoring_v2`: `5.830 ms` → `2.726 ms` (**-53.2% / 2.14×**).
- `get_my_notifications(false, 30)`: `0.674 ms` (`shared hit=116`).
