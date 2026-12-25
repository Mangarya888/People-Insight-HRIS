import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { useAuth } from '@/features/auth/useAuth';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';
import { EmployeeAssignmentsPanel } from '@/features/leaves/components/EmployeeAssignmentsPanel';
import { LeaveOperationsPanel } from '@/features/leaves/components/LeaveOperationsPanel';
import { LeavePoliciesPanel } from '@/features/leaves/components/LeavePoliciesPanel';
import { LeaveTypesPanel } from '@/features/leaves/components/LeaveTypesPanel';
import { LegacyResolutionPanel } from '@/features/leaves/components/LegacyResolutionPanel';
import { listEmployeeLeavePolicies } from '@/features/leaves/employeeLeavePolicyService';
import { listLeavePolicies } from '@/features/leaves/leavePolicyService';
import { listAdminLeaves } from '@/features/leaves/leaveService';
import { listLeaveTypes } from '@/features/leaves/leaveTypeService';
import type {
  Department,
  Employee,
  EmployeeLeavePolicyAssignment,
  LeavePolicy,
  LeaveRequest,
  LeaveTypeConfig,
} from '@/types/domain';

type LeaveAdminTab =
  | 'overview'
  | 'leave_types'
  | 'policies'
  | 'assignments'
  | 'accrual'
  | 'carry_forward'
  | 'adjustments'
  | 'legacy';

const TAB_LABELS: Array<{ id: LeaveAdminTab; label: string }> = [
  { id: 'overview', label: 'Ringkasan' },
  { id: 'leave_types', label: 'Jenis Cuti' },
  { id: 'policies', label: 'Kebijakan Cuti' },
  { id: 'assignments', label: 'Penugasan Karyawan' },
  { id: 'accrual', label: 'Accrual' },
  { id: 'carry_forward', label: 'Carry-Forward & Expiry' },
  { id: 'adjustments', label: 'Penyesuaian & Reversal' },
  { id: 'legacy', label: 'Resolusi Legacy' },
];

export function AdminLeaveManagementPage() {
  const { activeCompanyId } = useAuth();
  const [tab, setTab] = React.useState<LeaveAdminTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [leaveTypes, setLeaveTypes] = React.useState<LeaveTypeConfig[]>([]);
  const [policies, setPolicies] = React.useState<LeavePolicy[]>([]);
  const [assignments, setAssignments] = React.useState<EmployeeLeavePolicyAssignment[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);

  const loadAll = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const [lt, pol, assign, emp, dept, lv] = await Promise.all([
        listLeaveTypes(),
        listLeavePolicies(),
        listEmployeeLeavePolicies(),
        listEmployees(activeCompanyId),
        listDepartments(),
        listAdminLeaves(),
      ]);
      setLeaveTypes(lt);
      setPolicies(pol);
      setAssignments(assign);
      setEmployees(emp);
      setDepartments(dept);
      setLeaves(lv);
    } catch (err) {
      if (!silent) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat konfigurasi manajemen cuti.',
        );
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [activeCompanyId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const realtimeTables = React.useMemo(() => ['leave_requests'] as const, []);
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadAll(true);
  }, [loadAll]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    channelKey: 'admin-leave-management',
  });

  const legacyPendingCount = React.useMemo(() => {
    const deductsCodes = new Set(
      leaveTypes.filter((lt) => lt.deducts_balance).map((lt) => lt.code),
    );
    return leaves.filter(
      (lv) => lv.status === 'pending' && !lv.policy_id && deductsCodes.has(lv.leave_type),
    ).length;
  }, [leaveTypes, leaves]);

  return (
    <AppShell role="admin" pageTitle="Manajemen Kebijakan Cuti">
      <div className="space-y-6">
        <PageHeader
          title="Manajemen Kebijakan & Saldo Cuti"
          description="Konfigurasi jenis izin, kebijakan berversi, penugasan karyawan, accrual, carry-forward, dan buku besar saldo."
          action={<RealtimeLiveBadge status={realtimeStatus} />}
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-1 border-b border-border">
          {TAB_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                tab === item.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
              {item.id === 'legacy' && legacyPendingCount > 0 ? ` (${legacyPendingCount})` : ''}
            </button>
          ))}
        </div>

        {tab === 'overview' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Jenis Izin Aktif"
                value={String(leaveTypes.filter((lt) => lt.is_active).length)}
                helper={`${leaveTypes.length} total terdaftar`}
              />
              <MetricCard
                label="Kebijakan Cuti"
                value={String(policies.filter((p) => p.is_active).length)}
                helper={`${policies.length} total versi`}
              />
              <MetricCard
                label="Penugasan Aktif"
                value={String(assignments.length)}
                helper="Relasi karyawan–kebijakan"
              />
              <MetricCard
                label="Pending Legacy"
                value={String(legacyPendingCount)}
                helper="Perlu snapshot kebijakan"
              />
            </div>

            <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground space-y-2">
              <p className="font-semibold text-foreground">Panduan Alur Administrasi Cuti</p>
              <ol className="list-decimal pl-5 space-y-1">
                <li>Pastikan jenis izin dan syarat bukti telah dikonfigurasi di tab Jenis Cuti.</li>
                <li>Buat kebijakan cuti dan aturan kelayakan di tab Kebijakan Cuti.</li>
                <li>Tugaskan kebijakan ke karyawan aktif pada tab Penugasan Karyawan.</li>
                <li>
                  Jalankan accrual bulanan/tahunan dan carry-forward akhir tahun melalui Pusat
                  Operasi.
                </li>
              </ol>
            </div>
          </div>
        ) : null}

        {tab === 'leave_types' ? (
          <LeaveTypesPanel leaveTypes={leaveTypes} loading={loading} onRefresh={loadAll} />
        ) : null}

        {tab === 'policies' ? (
          <LeavePoliciesPanel
            policies={policies}
            leaveTypes={leaveTypes}
            departments={departments}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : null}

        {tab === 'assignments' ? (
          <EmployeeAssignmentsPanel
            assignments={assignments}
            employees={employees}
            policies={policies}
            departments={departments}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : null}

        {tab === 'accrual' || tab === 'carry_forward' || tab === 'adjustments' ? (
          <LeaveOperationsPanel
            section={tab}
            employees={employees}
            leaveTypes={leaveTypes}
            policies={policies}
          />
        ) : null}

        {tab === 'legacy' ? (
          <LegacyResolutionPanel
            leaves={leaves}
            leaveTypes={leaveTypes}
            assignments={assignments}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
