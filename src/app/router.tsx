import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminAnalyticsPage } from '@/features/analytics/AdminAnalyticsPage';
import { AdminAttendancePage } from '@/features/attendance/AdminAttendancePage';
import { EmployeeAttendancePage } from '@/features/attendance/EmployeeAttendancePage';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/NotFoundPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { EmployeeDashboardPage } from '@/features/dashboard/EmployeeDashboardPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminDocumentsPage } from '@/features/documents/AdminDocumentsPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import { EmployeeProfilePage } from '@/features/ess/EmployeeProfilePage';
import { AdminLeaveManagementPage } from '@/features/leaves/AdminLeaveManagementPage';
import { AdminLeavesPage } from '@/features/leaves/AdminLeavesPage';
import { EmployeeLeavesPage } from '@/features/leaves/EmployeeLeavesPage';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';
import { EmployeePayrollPage } from '@/features/payroll/EmployeePayrollPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

export function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/403" element={<ForbiddenPage />} />

      {/* Admin Protected Routes */}
      <Route element={<ProtectedRoute allowedRole="admin" />}>
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin/employees" element={<AdminEmployeesPage />} />
        <Route path="/admin/settings" element={<SettingsPage role="admin" />} />

        <Route path="/admin/attendance" element={<AdminAttendancePage />} />
        <Route path="/admin/leaves" element={<AdminLeavesPage />} />
        <Route path="/admin/leave-management" element={<AdminLeaveManagementPage />} />
        <Route path="/admin/documents" element={<AdminDocumentsPage />} />
        <Route path="/admin/payroll" element={<AdminPayrollPage />} />
        <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
        <Route path="/admin/data" element={<AdminDataPage />} />
      </Route>

      {/* Employee Protected Routes */}
      <Route element={<ProtectedRoute allowedRole="employee" />}>
        <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
        <Route path="/employee/settings" element={<SettingsPage role="employee" />} />

        <Route path="/employee/attendance" element={<EmployeeAttendancePage />} />
        <Route path="/employee/leaves" element={<EmployeeLeavesPage />} />
        <Route path="/employee/profile" element={<EmployeeProfilePage />} />
        <Route path="/employee/payroll" element={<EmployeePayrollPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
