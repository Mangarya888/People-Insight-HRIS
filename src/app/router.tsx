import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AdminWorkforceAnalyticsPage } from '@/features/analytics/AdminWorkforceAnalyticsPage';
import { AdminApprovalMonitoringPage } from '@/features/approvals/AdminApprovalMonitoringPage';
import { AdminApprovalWorkflowsPage } from '@/features/approvals/AdminApprovalWorkflowsPage';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { AdminAttendanceCorrectionsPage } from '@/features/attendance/AdminAttendanceCorrectionsPage';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import { EmployeeAttendanceCorrectionsPage } from '@/features/attendance/EmployeeAttendanceCorrectionsPage';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/NotFoundPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AdminCompaniesPage } from '@/features/companies/AdminCompaniesPage';
import { AdminGroupDashboardPage } from '@/features/companies/AdminGroupDashboardPage';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { EmployeeDashboardPage } from '@/features/dashboard/EmployeeDashboardPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminDocumentsPage } from '@/features/documents/AdminDocumentsPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import { EmployeeProfilePage } from '@/features/ess/EmployeeProfilePage';
import { AdminIntegrationsPage } from '@/features/integrations/AdminIntegrationsPage';
import { AdminLeaveManagementPage } from '@/features/leaves/AdminLeaveManagementPage';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { EmployeeLeavesPage } from '@/features/leaves/EmployeeLeavesPage';
import { AdminOrganizationPage } from '@/features/organization/AdminOrganizationPage';
import { AdminOvertimePage } from '@/features/overtime/AdminOvertimePage';
import { EmployeeOvertimePage } from '@/features/overtime/EmployeeOvertimePage';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import { AdminRbacPage } from '@/features/rbac/AdminRbacPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { AdminSchedulingPage } from '@/features/workforce/AdminSchedulingPage';

export function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/403" element={<ForbiddenPage />} />

      {/* Operational / Admin Permission-Aware Routes (legacy admin fallback + scoped RBAC) */}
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
        <Route path="/admin/attendance-corrections" element={<AdminAttendanceCorrectionsPage />} />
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
          <ProtectedRoute requiredPermissions={['leave.view', 'leave.approve', 'leave.manage']} />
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

      <Route element={<ProtectedRoute requiredPermissions={['reports.view']} />}>
        <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
        <Route path="/admin/workforce-analytics" element={<AdminWorkforceAnalyticsPage />} />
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
      </Route>

      <Route
        element={
          <ProtectedRoute
            requiredPermissions={['organization.view', 'organization.manage', 'access_control.manage']}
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
          />
        }
      >
        <Route path="/admin/approval-monitoring" element={<AdminApprovalMonitoringPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute requiredPermissions={['access_control.view', 'access_control.manage']} />
        }
      >
        <Route path="/admin/access-control" element={<AdminRbacPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute requiredPermissions={['access_control.manage', 'organization.manage']} />
        }
      >
        <Route path="/admin/integrations" element={<AdminIntegrationsPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute requiredPermissions={['attendance.manage', 'access_control.manage']} />
        }
      >
        <Route path="/admin/settings" element={<SettingsPage role="admin" />} />
      </Route>

      {/* Employee Self-Service & Unified Manager/Delegated Approvals Routes */}
      <Route element={<ProtectedRoute allowedRole="employee" />}>
        <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
        <Route path="/employee/approvals" element={<DelegatedApprovalsPage />} />
        <Route path="/employee/settings" element={<SettingsPage role="employee" />} />
        <Route path="/employee/attendance" element={<EmployeeAttendancePage />} />
        <Route path="/employee/attendance-corrections" element={<EmployeeAttendanceCorrectionsPage />} />
        <Route path="/employee/overtime" element={<EmployeeOvertimePage />} />
        <Route path="/employee/leaves" element={<EmployeeLeavesPage />} />
        <Route path="/employee/profile" element={<EmployeeProfilePage />} />
        <Route path="/employee/payroll" element={<EmployeePayrollPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
