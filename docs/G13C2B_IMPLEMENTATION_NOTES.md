# G13C.2B Implementation Notes — Frontend Operational Permission & Delegated Queue Alignment

> **Milestone:** HRIS 2.0 — Task G13C.2B (Frontend Operational Permission & Delegated Queue Alignment)
> **Status:** Code & Mocked Unit Test Verification Complete; Live PostgreSQL Integration Deferred (`BLOCKED`)
> **Prerequisite:** `docs/G13C2A_IMPLEMENTATION_NOTES.md` (`0014_g13c_operational_enforcement.sql`)

---

## 1. Authentication & Permission Evaluation

- **`AuthContext.tsx` & `useAuth.ts`:**
  - Added `permissionsLoading` state so `ProtectedRoute` waits for `get_my_permissions()` before evaluating operational routes.
  - Cleared `permissions`, `permissionsError`, and `permissionsLoading` on `SIGNED_OUT`.
  - Preserved `refreshPermissions()` for immediate UI re-sync after role/delegation mutations or error retry.
- **`usePermission.ts`:**
  - Added `isEmployeeSelfOnly()` mirroring migration `0014` (`r.code <> 'employee_self'`) so `employee_self` baseline grants never unlock operational `/admin/*` routes or sidebar modules.
  - Added `evaluateOperationalPermissions()`, `useAnyPermission()`, `getActiveDelegatedGrants()`, and `hasOperationalConsoleAccess()` with automatic client-side filtering of expired delegations (`valid_until < nowIso`).
  - Preserved 100% legacy admin fallback (`profiles.role = 'admin'` with `is_legacy_admin_fallback = true` or unavailable `0013` RPC).

---

## 2. Permission-Aware Routing & Dynamic Sidebar

- **`ProtectedRoute.tsx` & `router.tsx`:**
  - Replaced the single static `allowedRole="admin"` wrapper with per-module `requiredPermissions` route guards while keeping `allowedRole="employee"` intact for all Employee Self-Service routes.
  - Added `/employee/approvals` (`DelegatedApprovalsPage`) for unified manager + delegated Stage-1 approvals.
  - Unauthorized users are redirected cleanly to `/403` (`ForbiddenPage.tsx`).
- **`AppShell.tsx`:**
  - Dynamically filters `ADMIN_NAV_ITEMS` by `requiredPermissions`.
  - Displays an authorized **"Modul Operasional"** section in the employee sidebar for scoped operational users (`profiles.role = 'employee'` with active RBAC grants such as `finance_approver`, `hr_manager`, or `department_manager`), and provides a **"Layanan Mandiri"** return link when viewing `/admin/*` pages.
  - Displays the user's primary RBAC role name and a non-blocking retry banner when `permissionsError` occurs.

---

## 3. Module-by-Module UI Permission Gating & Finance Experience

| Module | Page | UI Permission Controls |
|---|---|---|
| **Payroll (Finance + HR SoD)** | `AdminPayrollPage.tsx` | `payroll.manage` gates `Komponen gaji` tab, `Generate draft payroll`, `Penyesuaian draft`, and skips `listEmployees()` / `listSalaryComponents()` for `finance_approver`. `payroll.approve` gates `Finalisasi periode` and `Tandai dibayar (simulasi)`. |
| **Reports & Data Management** | `AdminDataPage.tsx` | `employee.create` + `employee.manage` gates `Import CSV`; `attendance.manage` gates `Pipeline ETL`; `reports.export` + domain view permissions (`employee.view`, `attendance.view`, `leave.view`, `payroll.view`) filter the 4 CSV report cards so `finance_approver` only sees **Laporan Payroll Final (Simulasi)**. |
| **Employees** | `AdminEmployeesPage.tsx` | `employee.create` gates `+ Tambah karyawan`, `employee.update`/`employee.manage` gates `Edit master`, `employee.manage` gates `Nonaktifkan`, `organization.manage` gates `+ Tambah departemen`. |
| **Organization** | `AdminOrganizationPage.tsx` | Displays read-only notice when user holds `organization.view` without `organization.manage`. |
| **Leaves** | `AdminLeavesPage.tsx` | `leave.approve` + `leave.manage` gates Stage-2 `Setujui Final`/`Tolak`; `leave.manage` gates `Eskalasi ke HR`. |
| **Overtime** | `AdminOvertimePage.tsx` | `payroll.manage` gates `Kebijakan & Tarif Lembur` tab (hidden for `finance_approver`). |
| **Attendance Corrections** | `AdminAttendanceCorrectionsPage.tsx` | `attendance.manage` gates Stage-2 `Setujui & Terapkan` / `Kembalikan` / `Tolak`; `reports.export` gates `Ekspor CSV`. |
| **Documents** | `AdminDocumentsPage.tsx` | `employee.manage` gates `Verifikasi` / `Tolak`. |
| **Analytics** | `AdminAnalyticsPage.tsx`, `AdminWorkforceAnalyticsPage.tsx` | `reports.export` gates `Ekspor CSV`. |
| **Access Control** | `AdminRbacPage.tsx` | `access_control.manage` gates write controls and triggers `refreshPermissions()` after updates. |

---

## 4. Unified Delegated Approval Queue (`/employee/approvals`)

- Created `src/features/approvals/DelegatedApprovalsPage.tsx` combining **Izin & Cuti**, **Lembur**, and **Koreksi Absensi** Stage-1 queues via existing backend RPCs (`get_manager_leave_requests`, `get_manager_overtime_requests`, `get_manager_attendance_corrections`).
- Displays active delegation context (delegator identity, delegated permissions, scope, and validity window) while automatically hiding expired and revoked delegations.
- Blocks self-approval in UI (`item.employee_id === context.employee_id`) and preserves existing approval timelines (`ApprovalTimeline`, `AttendanceCorrectionTimeline`, overtime logs) and workflow stages.
