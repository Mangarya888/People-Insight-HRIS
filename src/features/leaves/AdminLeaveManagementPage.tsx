import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { type PageTabItem, PageTabs } from '@/components/common/PageTabs';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { useAuth } from '@/features/auth/useAuth';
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
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import type {
  Department,
  Employee,
  EmployeeLeavePolicyAssignment,
  LeavePolicy,
  LeaveRequest,
  LeaveTypeConfig,
} from '@/types/domain';

type LeaveAdminTab = 'policies_types' | 'assignments' | 'operations' | 'legacy';
type PolicySubTab = 'leave_types' | 'policies';
type OperationSubTab = 'accrual' | 'carry_forward' | 'adjustments';

const OPERATION_SUBTABS: Array<{ id: OperationSubTab; label: string }> = [
  { id: 'accrual', label: 'Alokasi & Akrual' },
  { id: 'carry_forward', label: 'Sisa Cuti & Kedaluwarsa' },
  { id: 'adjustments', label: 'Penyesuaian & Pembatalan' },
];

export function AdminLeaveManagementPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeCompanyId } = useAuth();
  const [tab, setTab] = React.useState<LeaveAdminTab>('policies_types');
  const [policySubTab, setPolicySubTab] = React.useState<PolicySubTab>('leave_types');
  const [operationSubTab, setOperationSubTab] = React.useState<OperationSubTab>('accrual');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [leaveTypes, setLeaveTypes] = React.useState<LeaveTypeConfig[]>([]);
  const [policies, setPolicies] = React.useState<LeavePolicy[]>([]);
  const [assignments, setAssignments] = React.useState<EmployeeLeavePolicyAssignment[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [leaves, setLeaves] = React.useState<LeaveRequest[]>([]);

  const loadAll = React.useCallback(
    async (silent = false) => {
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
    },
    [activeCompanyId],
  );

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

  React.useEffect(() => {
    if (tab === 'legacy' && legacyPendingCount === 0) {
      setTab('policies_types');
    }
  }, [legacyPendingCount, tab]);

  const tabItems = React.useMemo<PageTabItem<LeaveAdminTab>[]>(() => {
    const items: PageTabItem<LeaveAdminTab>[] = [
      {
        id: 'policies_types',
        label: 'Jenis & Kebijakan',
        count: leaveTypes.length + policies.length,
      },
      {
        id: 'assignments',
        label: 'Penugasan Karyawan',
        count: assignments.length,
      },
      {
        id: 'operations',
        label: 'Operasi & Saldo',
      },
    ];
    if (legacyPendingCount > 0) {
      items.push({
        id: 'legacy',
        label: 'Resolusi Data Lama',
        count: legacyPendingCount,
      });
    }
    return items;
  }, [assignments.length, leaveTypes.length, legacyPendingCount, policies.length]);

  const activeLeaveTypeCount = leaveTypes.filter((lt) => lt.is_active).length;
  const activePolicyCount = policies.filter((p) => p.is_active).length;

  const content = (
      <div className="space-y-5">
        {!embedded ? (
          <PageHeader
            title="Kebijakan Cuti"
            description="Atur jenis izin, kebijakan cuti, penugasan karyawan, serta operasi alokasi dan saldo tahunan."
            action={<RealtimeLiveBadge status={realtimeStatus} />}
          />
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <KpiStrip
          columns={legacyPendingCount > 0 ? 4 : 3}
          ariaLabel="Ringkasan konfigurasi kebijakan cuti"
        >
          <MetricCard
            variant="strip"
            label="Jenis Izin Aktif"
            value={String(activeLeaveTypeCount)}
            helper={`${leaveTypes.length} total terdaftar`}
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Kebijakan Aktif"
            value={String(activePolicyCount)}
            helper={`${policies.length} total versi`}
            loading={loading}
          />
          <MetricCard
            variant="strip"
            label="Penugasan Karyawan"
            value={String(assignments.length)}
            helper="Relasi karyawan–kebijakan"
            loading={loading}
          />
          {legacyPendingCount > 0 ? (
            <MetricCard
              variant="strip"
              label="Resolusi Data Lama"
              value={String(legacyPendingCount)}
              helper="Perlu penyesuaian kebijakan"
              onClick={() => setTab('legacy')}
              loading={loading}
            />
          ) : null}
        </KpiStrip>

        <PageTabs<LeaveAdminTab>
          items={tabItems}
          value={tab}
          onChange={setTab}
          ariaLabel="Tab kebijakan cuti"
        />

        {tab === 'policies_types' ? (
          <div className="space-y-4">
            <div
              role="group"
              aria-label="Sub-bagian jenis dan kebijakan cuti"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
            >
              <button
                type="button"
                aria-pressed={policySubTab === 'leave_types'}
                onClick={() => setPolicySubTab('leave_types')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  policySubTab === 'leave_types'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Jenis Cuti ({leaveTypes.length})
              </button>
              <button
                type="button"
                aria-pressed={policySubTab === 'policies'}
                onClick={() => setPolicySubTab('policies')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  policySubTab === 'policies'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Kebijakan Cuti ({policies.length})
              </button>
            </div>

            {policySubTab === 'leave_types' ? (
              <LeaveTypesPanel leaveTypes={leaveTypes} loading={loading} onRefresh={loadAll} />
            ) : (
              <LeavePoliciesPanel
                policies={policies}
                leaveTypes={leaveTypes}
                departments={departments}
                loading={loading}
                onRefresh={loadAll}
              />
            )}
          </div>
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

        {tab === 'operations' ? (
          <div className="space-y-4">
            <div
              role="group"
              aria-label="Sub-bagian operasi saldo cuti"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
            >
              {OPERATION_SUBTABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={operationSubTab === item.id}
                  onClick={() => setOperationSubTab(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    operationSubTab === item.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <LeaveOperationsPanel
              section={operationSubTab}
              employees={employees}
              leaveTypes={leaveTypes}
              policies={policies}
            />
          </div>
        ) : null}

        {tab === 'legacy' && legacyPendingCount > 0 ? (
          <LegacyResolutionPanel
            leaves={leaves}
            leaveTypes={leaveTypes}
            assignments={assignments}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : null}
      </div>
  );

  if (embedded) return content;

  return (
    <AppShell role="admin" pageTitle="Kebijakan Cuti">
      {content}
    </AppShell>
  );
}
