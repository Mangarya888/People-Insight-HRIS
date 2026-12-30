import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { PersistentAppShell } from '@/app/layouts/AppShell';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/NotFoundPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';

const AdminAnalyticsPage = lazy(() =>
  import('@/features/analytics/AdminAnalyticsPage').then((m) => ({
    default: m.AdminAnalyticsPage,
  })),
);
const AdminApprovalMonitoringPage = lazy(() =>
  import('@/features/approvals/AdminApprovalMonitoringPage').then((m) => ({
    default: m.AdminApprovalMonitoringPage,
  })),
);
const AdminApprovalWorkflowsPage = lazy(() =>
  import('@/features/approvals/AdminApprovalWorkflowsPage').then((m) => ({
    default: m.AdminApprovalWorkflowsPage,
  })),
);
const DelegatedApprovalsPage = lazy(() =>
  import('@/features/approvals/DelegatedApprovalsPage').then((m) => ({
    default: m.DelegatedApprovalsPage,
  })),
);
const AdminAttendanceCorrectionsPage = lazy(() =>
  import('@/features/attendance/AdminAttendanceCorrectionsPage').then((m) => ({
    default: m.AdminAttendanceCorrectionsPage,
  })),
);
const AdminAttendancePage = lazy(() =>
  import('@/features/attendance/AdminAttendancePage').then((m) => ({
    default: m.AdminAttendancePage,
  })),
);
const EmployeeAttendanceCorrectionsPage = lazy(() =>
  import('@/features/attendance/EmployeeAttendanceCorrectionsPage').then((m) => ({
    default: m.EmployeeAttendanceCorrectionsPage,
  })),
);
const EmployeeAttendancePage = lazy(() =>
  import('@/features/attendance/EmployeeAttendancePage').then((m) => ({
    default: m.EmployeeAttendancePage,
  })),
);
const AdminCompaniesPage = lazy(() =>
  import('@/features/companies/AdminCompaniesPage').then((m) => ({
    default: m.AdminCompaniesPage,
  })),
);
const AdminGroupDashboardPage = lazy(() =>
  import('@/features/companies/AdminGroupDashboardPage').then((m) => ({
    default: m.AdminGroupDashboardPage,
  })),
);
const AdminDashboardPage = lazy(() =>
  import('@/features/dashboard/AdminDashboardPage').then((m) => ({
    default: m.AdminDashboardPage,
  })),
);
const EmployeeDashboardPage = lazy(() =>
  import('@/features/dashboard/EmployeeDashboardPage').then((m) => ({
    default: m.EmployeeDashboardPage,
  })),
);
const AdminDataPage = lazy(() =>
  import('@/features/data-management/AdminDataPage').then((m) => ({
    default: m.AdminDataPage,
  })),
);
const AdminDocumentsPage = lazy(() =>
  import('@/features/documents/AdminDocumentsPage').then((m) => ({
    default: m.AdminDocumentsPage,
  })),
);
const AdminEmployeesPage = lazy(() =>
  import('@/features/employees/AdminEmployeesPage').then((m) => ({
    default: m.AdminEmployeesPage,
  })),
);
const EmployeeProfilePage = lazy(() =>
  import('@/features/ess/EmployeeProfilePage').then((m) => ({
    default: m.EmployeeProfilePage,
  })),
);
const AdminIntegrationsPage = lazy(() =>
  import('@/features/integrations/AdminIntegrationsPage').then((m) => ({
    default: m.AdminIntegrationsPage,
  })),
);
const AdminLeaveManagementPage = lazy(() =>
  import('@/features/leaves/AdminLeaveManagementPage').then((m) => ({
    default: m.AdminLeaveManagementPage,
  })),
);
const AdminLeavesPage = lazy(() =>
  import('@/features/leaves/AdminLeavesPage').then((m) => ({
    default: m.AdminLeavesPage,
  })),
);
const EmployeeLeavesPage = lazy(() =>
  import('@/features/leaves/EmployeeLeavesPage').then((m) => ({
    default: m.EmployeeLeavesPage,
  })),
);
const AdminOrganizationPage = lazy(() =>
  import('@/features/organization/AdminOrganizationPage').then((m) => ({
    default: m.AdminOrganizationPage,
  })),
);
const AdminOvertimePage = lazy(() =>
  import('@/features/overtime/AdminOvertimePage').then((m) => ({
    default: m.AdminOvertimePage,
  })),
);
const EmployeeOvertimePage = lazy(() =>
  import('@/features/overtime/EmployeeOvertimePage').then((m) => ({
    default: m.EmployeeOvertimePage,
  })),
);
const AdminPayrollPage = lazy(() =>
  import('@/features/payroll/AdminPayrollPage').then((m) => ({
    default: m.AdminPayrollPage,
  })),
);
const EmployeePayrollPage = lazy(() =>
  import('@/features/payroll/EmployeePayrollPage').then((m) => ({
    default: m.EmployeePayrollPage,
  })),
);
const AdminRbacPage = lazy(() =>
  import('@/features/rbac/AdminRbacPage').then((m) => ({
    default: m.AdminRbacPage,
  })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({
    default: m.SettingsPage,
  })),
);
const AdminSchedulingPage = lazy(() =>
  import('@/features/workforce/AdminSchedulingPage').then((m) => ({
    default: m.AdminSchedulingPage,
  })),
);

function PageRouteFallback() {
  return (
    <div
      className="min-h-screen bg-background p-6 lg:p-8"
      role="status"
      aria-busy="true"
      aria-label="Memuat halaman"
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="space-y-2">
          <div className="skeleton-shimmer h-7 w-56 rounded-md" />
          <div className="skeleton-shimmer h-4 w-80 max-w-full rounded-md" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-[10px] border border-border bg-card p-5 space-y-3"
            >
              <div className="skeleton-shimmer h-3.5 w-24 rounded" />
              <div className="skeleton-shimmer h-7 w-20 rounded" />
              <div className="skeleton-shimmer h-3 w-32 rounded" />
            </div>
          ))}
        </div>
        <div className="rounded-[10px] border border-border bg-card p-5 space-y-3">
          <div className="skeleton-shimmer h-5 w-44 rounded" />
          <div className="skeleton-shimmer h-10 w-full rounded-md" />
          <div className="skeleton-shimmer h-10 w-full rounded-md" />
          <div className="skeleton-shimmer h-10 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<PageRouteFallback />}>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/403" element={<ForbiddenPage />} />

        {/* Persistent Operational / Admin Shell (preserves sidebar DOM, scrollTop & mini-rail) */}
        <Route element={<PersistentAppShell role="admin" />}>
          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'reports.view',
                  'employee.view',
                  'attendance.view',
                  'leave.view',
                  'overtime.view',
                  'payroll.view',
                  'organization.view',
                  'access_control.view',
                ]}
              />
            }
          >
            <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'employee.view',
                  'employee.create',
                  'employee.update',
                  'employee.manage',
                ]}
              />
            }
          >
            <Route path="/admin/employees" element={<AdminEmployeesPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requiredPermissions={['organization.view', 'organization.manage']} />
            }
          >
            <Route path="/admin/organization" element={<AdminOrganizationPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requiredPermissions={['attendance.view', 'attendance.manage']} />
            }
          >
            <Route path="/admin/attendance" element={<AdminAttendancePage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requiredPermissions={['attendance.manage', 'attendance.approve']} />
            }
          >
            <Route
              path="/admin/attendance-corrections"
              element={<AdminAttendanceCorrectionsPage />}
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermissions={['attendance.manage']} />}>
            <Route path="/admin/workforce-scheduling" element={<AdminSchedulingPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute requiredPermissions={['overtime.view', 'overtime.approve']} />
            }
          >
            <Route path="/admin/overtime" element={<AdminOvertimePage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['leave.view', 'leave.approve', 'leave.manage']}
              />
            }
          >
            <Route path="/admin/leaves" element={<AdminLeavesPage />} />
          </Route>

          <Route element={<ProtectedRoute requiredPermissions={['leave.manage']} />}>
            <Route path="/admin/leave-management" element={<AdminLeaveManagementPage />} />
          </Route>

          <Route element={<ProtectedRoute requiredPermissions={['employee.manage']} />}>
            <Route path="/admin/documents" element={<AdminDocumentsPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['payroll.view', 'payroll.manage', 'payroll.approve']}
              />
            }
          >
            <Route path="/admin/payroll" element={<AdminPayrollPage />} />
          </Route>

          <Route element={<ProtectedRoute requiredPermissions={['reports.view']} scope="company" />}>
            <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          </Route>

          <Route element={<ProtectedRoute requiredPermissions={['reports.view']} scope="company" />}>
            <Route
              path="/admin/workforce-analytics"
              element={<Navigate to="/admin/analytics?tab=workforce" replace />}
            />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['reports.export', 'employee.create', 'attendance.manage']}
              />
            }
          >
            <Route path="/admin/data" element={<AdminDataPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'reports.view',
                  'organization.view',
                  'payroll.approve',
                  'access_control.view',
                ]}
              />
            }
          >
            <Route path="/admin/group-dashboard" element={<AdminGroupDashboardPage />} />
            <Route
              path="/admin/group"
              element={<Navigate to="/admin/group-dashboard" replace />}
            />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'organization.view',
                  'organization.manage',
                  'access_control.manage',
                ]}
              />
            }
          >
            <Route path="/admin/companies" element={<AdminCompaniesPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'access_control.view',
                  'access_control.manage',
                  'organization.manage',
                ]}
              />
            }
          >
            <Route path="/admin/approval-workflows" element={<AdminApprovalWorkflowsPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={[
                  'access_control.view',
                  'leave.manage',
                  'attendance.manage',
                  'payroll.approve',
                  'reports.view',
                ]}
                scope="company"
              />
            }
          >
            <Route path="/admin/approval-monitoring" element={<AdminApprovalMonitoringPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['access_control.view', 'access_control.manage']}
              />
            }
          >
            <Route path="/admin/access-control" element={<AdminRbacPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['access_control.manage', 'organization.manage']}
              />
            }
          >
            <Route path="/admin/integrations" element={<AdminIntegrationsPage />} />
          </Route>

          <Route
            element={
              <ProtectedRoute
                requiredPermissions={['attendance.manage', 'access_control.manage']}
              />
            }
          >
            <Route path="/admin/settings" element={<SettingsPage role="admin" />} />
          </Route>
        </Route>

        {/* Persistent Employee Self-Service & Unified Manager/Delegated Approvals Shell */}
        <Route element={<PersistentAppShell role="employee" />}>
          <Route element={<ProtectedRoute allowedRole="employee" />}>
            <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
            <Route path="/employee/approvals" element={<DelegatedApprovalsPage />} />
            <Route path="/employee/settings" element={<SettingsPage role="employee" />} />
            <Route path="/employee/attendance" element={<EmployeeAttendancePage />} />
            <Route
              path="/employee/attendance-corrections"
              element={<EmployeeAttendanceCorrectionsPage />}
            />
            <Route
              path="/employee/corrections"
              element={<EmployeeAttendanceCorrectionsPage />}
            />
            <Route path="/employee/overtime" element={<EmployeeOvertimePage />} />
            <Route path="/employee/leaves" element={<EmployeeLeavesPage />} />
            <Route path="/employee/profile" element={<EmployeeProfilePage />} />
            <Route path="/employee/payroll" element={<EmployeePayrollPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
