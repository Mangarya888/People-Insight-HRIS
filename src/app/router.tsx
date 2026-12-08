import { Navigate, Route, Routes } from 'react-router-dom';
import { ForbiddenPage } from '@/features/auth/ForbiddenPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/NotFoundPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { ModulePendingPage } from '@/features/common/ModulePendingPage';
import { AdminDashboardPage } from '@/features/dashboard/AdminDashboardPage';
import { EmployeeDashboardPage } from '@/features/dashboard/EmployeeDashboardPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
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

        <Route
          path="/admin/attendance"
          element={<ModulePendingPage role="admin" title="Absensi HR" targetGate="Gate G3" />}
        />
        <Route
          path="/admin/leaves"
          element={<ModulePendingPage role="admin" title="Pengajuan izin" targetGate="Gate G3" />}
        />
        <Route
          path="/admin/documents"
          element={<ModulePendingPage role="admin" title="Dokumen karyawan" targetGate="Gate G2" />}
        />
        <Route
          path="/admin/payroll"
          element={<ModulePendingPage role="admin" title="Payroll" targetGate="Gate G4" />}
        />
        <Route
          path="/admin/analytics"
          element={<ModulePendingPage role="admin" title="Analitik SDM" targetGate="Gate G5" />}
        />
        <Route
          path="/admin/data"
          element={<ModulePendingPage role="admin" title="Manajemen data" targetGate="Gate G5" />}
        />
      </Route>

      {/* Employee Protected Routes */}
      <Route element={<ProtectedRoute allowedRole="employee" />}>
        <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
        <Route path="/employee/settings" element={<SettingsPage role="employee" />} />

        <Route
          path="/employee/attendance"
          element={<ModulePendingPage role="employee" title="Absensi" targetGate="Gate G3" />}
        />
        <Route
          path="/employee/leaves"
          element={<ModulePendingPage role="employee" title="Pengajuan izin" targetGate="Gate G3" />}
        />
        <Route
          path="/employee/profile"
          element={<ModulePendingPage role="employee" title="Profil & Dokumen" targetGate="Gate G2" />}
        />
        <Route
          path="/employee/payroll"
          element={<ModulePendingPage role="employee" title="Gaji & slip" targetGate="Gate G4" />}
        />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
