# PeopleInsight HRIS 2.0 — Enterprise Approval Engine Design (G13A)

> **Status:** `DESIGN ONLY (G13A)` — Diimplementasikan di **G13D**.  
> **Prinsip Kompatibilitas:** Menyatukan konfigurasi alur multi-tahap untuk `leave`, `overtime`, `attendance_correction`, dan `payroll_adjustment` tanpa memecahkan antrean yang sedang `pending` di `0006`–`0010`.

---

## 1. Diagram Alur & Transisi State Konfigurabel

```
  [ Karyawan Mengajukan ]
            │
            ▼
  Resolve approval_workflows terbaik (berdasarkan company / modul / kondisi)
            │
            ├─(0 langkah memenuhi)──► [ Langsung disetujui / Error kebijakan ]
            │
            ▼
  [ Instance: overall_status = 'pending', current_step_order = 1 ]
            │
            ├── Approver (atau Delegasi sah) memilih:
            │     ├─ REJECT   ──► overall_status = 'rejected'  (Terminal, wajib alasan)
            │     ├─ RETURN   ──► overall_status = 'returned'  (Karyawan revisi & resubmit)
            │     └─ APPROVE  ──► Apakah masih ada step_order berikutnya?
            │                         ├─ YA    ──► current_step_order + 1 (mis. Manager → HR → Finance)
            │                         └─ TIDAK ──► overall_status = 'approved' (Terminal + Eksekusi Efek Bisnis)
            │
            ├── Karyawan membatalkan (selama non-terminal):
            │     └─ CANCEL   ──► overall_status = 'cancelled' (Terminal)
            │
            └── Eskalasi Terkontrol (SLA terlewati / Approver tidak aktif):
                  └─ ESCALATE ──► Log 'escalated' + alihkan step aktif ke escalation_target / HR
```

---

## 2. Pemetaan Jenis Tahap (*Step Types*)

| `approver_type` | Cara Resolusi Approver Saat Step Aktif | Fallback Jika Kosong / Tidak Aktif |
|---|---|---|
| `solid_manager` | Membaca snapshot `assigned_manager_id` (dari `reporting_lines` `solid` / `employees.manager_id`). | Lewati langkah otomatis **hanya jika** kebijakan workflow mengizinkan (`skip_if_no_manager = true`), atau eskalasi ke `hr`. |
| `department_head` | Membaca `departments.head_employee_id` dari penugasan utama pemohon. | Jika kepala departemen = pemohon (self), otomatis naik ke `parent_department` atau `hr`. |
| `hr` | Setiap user aktif dengan permission `*.request.approve_hr` pada scope perusahaan/departemen pemohon. | Wajib diselesaikan oleh HR Admin perusahaan / Global Super Admin. |
| `finance` | Setiap user aktif dengan permission `*.request.approve_fin` (mis. untuk lembur bernominal besar atau penyesuaian payroll). | Wajib diselesaikan oleh `finance_approver` atau `super_admin`. |
| `specific_role` | Role tertentu dalam `user_role_assignments` pada scope terkait. | Eskalasi ke `hr` / `company_admin`. |
| `specific_employee` | Karyawan spesifik (mis. Direktur Operasional untuk cuti > 7 hari). | Eskalasi ke `company_admin` jika status karyawan nonaktif. |

---

## 3. Aturan Integritas, Delegasi & Konkurensi

1. **Snapshot Kebijakan Saat Submit:** Saat `approval_instances` dibuat pada waktu pengajuan, seluruh daftar `step_order` dari versi workflow saat itu dikunci (atau referensi `workflow_id` berversi immutable) sehingga perubahan matriks persetujuan di tengah jalan tidak mengacaukan pengajuan yang sedang berjalan.
2. **Validasi Paksa di PostgreSQL:**
   - Pemanggil RPC `process_approval_action(p_instance_id, p_action, p_note)` divalidasi di sisi server apakah `auth.uid()` adalah:
     (a) approver yang ditunjuk pada `current_step_order`, ATAU
     (b) penerima `permission_delegations` aktif dari approver tersebut (`allow_delegation = true`), ATAU
     (c) aktor sah untuk eskalasi (`hr`/`company_admin`) bila melakukan aksi `escalate`.
   - **Self-Approval Guard:** Jika `actor_employee_id = requester_employee_id`, transaksi selalu gagal dengan `SELF_APPROVAL_FORBIDDEN`.
3. **Penguncian Deterministik (*Advisory Locks*):**
   - Menyeragamkan urutan penguncian dengan `0006`–`0010`:
     `pg_advisory_xact_lock(hashtext('approval_instance:' || p_instance_id::text))` → lalu jika langkah terakhir memicu efek bisnis terminal (potong saldo cuti FEFO, catat jam lembur terverifikasi, atau koreksi `attendances`), ambil lock `att_leave:{employee_id}` / `payroll:{period_id}` secara deterministik agar tidak terjadi *deadlock* atau *double execution*.
4. **Efek Bisnis Terminal Terisolasi:**
   - Selama status masih `pending` atau `returned`, **tidak ada** pemotongan saldo cuti, **tidak ada** perubahan tabel `attendances`, dan **tidak ada** penambahan `overtime_auto` ke payroll.
   - Efek bisnis hanya dieksekusi sekali ketika langkah terakhir menyetujui (`overall_status = 'approved'`), di dalam transaksi atomik yang sama.

---

## 4. Strategi Koeksistensi dengan Alur G6–G8 Eksisting

- Pada `G13D`, tabel `leave_requests`, `overtime_requests`, dan `attendance_correction_requests` diberi kolom opsional `approval_instance_id uuid NULL`.
- **Migrasi Nol-Gangguan:**
  - Semua record lama yang dibuat sebelum `G13D` (`approval_instance_id IS NULL`) tetap dapat di-review, di-return, di-cancel, atau di-escalate menggunakan RPC G6–G8 (`manager_review_*`, `review_*`).
  - Pengajuan baru menggunakan RPC engine G13D bila ada `approval_workflows` aktif untuk modul & perusahaan tersebut, sambil tetap memperbarui status ringkasan (`status`, `approval_stage`) agar dashboard dan analitik G1–G8 tetap terbaca konsisten tanpa perbaikan massal pada query laporan lama.
- **Catatan Zero-Budget Eskalasi Otomatis:** Karena Supabase Free tidak menyediakan worker daemon terpisah dan `pg_cron` tidak selalu diaktifkan di semua tier gratis tanpa tambahan, pengecekan SLA yang melewati batas (`sla_hours`) dilakukan melalui: (1) indikator visual & filter **"Melewati SLA"** di antrean HR/Admin, serta (2) RPC `admin_escalate_overdue_approvals()` yang dipicu oleh HR melalui satu klik di UI (pola yang sama seperti `admin_run_leave_accrual` di G7).
