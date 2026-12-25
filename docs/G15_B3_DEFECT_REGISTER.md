# G15-B.3 — Register Defect

Seluruh **15 defect** terverifikasi telah diperbaiki dan ditutup (**`15/15 CLOSED`**) pada lingkungan lokal.

| ID | Prioritas | Ringkasan | Remediasi | Status |
| :--- | :--- | :--- | :--- | :--- |
| `DEF-G15B3-01` | P0 | Hijack URA lintas perusahaan, absennya no-permission-expansion, & `company_id` audit kosong | Migrasi `0029` | CLOSED |
| `DEF-G15B3-02` | P0 | Invalidasi delegasi saat membership dicabut, validasi scope delegasi di engine, dukungan delegasi `hr`/`finance`/`specific_role`, RPC update | Migrasi `0029` + UI | CLOSED |
| `DEF-G15B3-03` | P0 | `resubmit_*`/`cancel_*` crash `USE_APPROVAL_ENGINE` & parity finalisasi G7/G8 | Migrasi `0029` + `EmployeeLeavesPage.tsx` | CLOSED |
| `DEF-G15B3-04` | P0 | Advisory lock kanonik belum konsisten pada eskalasi, cancel/resubmit, submit, & revoke delegasi | Migrasi `0029` (`C1–C8` PASS) | CLOSED |
| `DEF-G15B3-05` | P1 | Tabel `notifications`, deduplikasi, & UI bell belum ada | Migrasi `0029` + `NotificationBell.tsx` | CLOSED |
| `DEF-G15B3-06` | P1 | `approval_step_decisions` tanpa `previous_status`/`new_status` | Migrasi `0029` + timeline UI | CLOSED |
| `DEF-G15B3-07` | P1 | Guard aktor berbeda parallel `ALL`, `department_head` skip, UI builder scope/employee/escalation | Migrasi `0029` + `AdminApprovalWorkflowsPage.tsx` | CLOSED |
| `DEF-G15B3-08` | P1 | Scope `company` RBAC masih dinonaktifkan, absennya Edit Delegation UI & `scope_label` | Migrasi `0029` + `RbacAssignmentDelegationPanels.tsx` | CLOSED |
| `DEF-G15B3-09` | P1 | History pre-decision, filter departemen monitoring, tab `Riwayat Keputusan`, duplikat `WITA WITA` | Migrasi `0029` + `DelegatedApprovalsPage.tsx` | CLOSED |
| `DEF-G15B3-10` | P2 | `summary` menghitung record nonaktif & RLS `role_permissions` kurang lengkap | Migrasi `0029` | CLOSED |
| `DEF-G15B3-11` | P2 | 4 composite index performa belum ada | Migrasi `0029` | CLOSED |
| `DEF-G15B3-12` | P0 | Crash `SQLSTATE 42703` (`hr_reviewed_by`/`hr_note`) di `process_approval_action` | Migrasi `0029` | CLOSED |
| `DEF-G15B3-13` | P1 | Bug presedensi `NULLS FIRST` workflow global vs company di `submit_approval_instance` | Migrasi `0029` | CLOSED |
| `DEF-G15B3-14` | P1 | `AdminLeavesPage` belum memakai `approval_instance_id` & `AdminApprovalMonitoringPage` belum punya tab Inbox/Riwayat | `AdminLeavesPage.tsx`, `leaveService.ts`, `AdminApprovalMonitoringPage.tsx` | CLOSED |
| `DEF-G15B3-15` | P2 | `ProtectedRoute` me-remount halaman saat `refreshPermissions()` di background (`permissionsLoading=true`) | `ProtectedRoute.tsx` | CLOSED |
