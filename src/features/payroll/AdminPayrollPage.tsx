import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { getApprovalInstanceHistory } from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import { callOptional } from '@/features/payroll/components/payrollHelpers';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { PayrollWorkflowStepper } from '@/features/payroll/components/PayrollWorkflowStepper';
import { SalaryComponentsTab } from '@/features/payroll/components/SalaryComponentsTab';
import * as payrollService from '@/features/payroll/payrollService';
import {
  PayrollBankBatchPanel,
  PayrollOffcyclePanel,
  PayrollRevisionPanel,
} from '@/features/payroll/PayrollExpansionPanels';
import { usePermission } from '@/features/rbac/usePermission';
import { formatCurrency } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  ApprovalStepDecisionRow,
  Employee,
  EmployeeOffboardingSummary,
  EmployeeTaxProfile,
  PayrollBankBatch,
  PayrollOffcycleRun,
  PayrollPeriod,
  PayrollRecord,
  PayrollRevisionRun,
  PayrollStatutoryBreakdown,
  SalaryComponent,
} from '@/types/domain';

type PayrollTab = 'periods' | 'components' | 'offcycle' | 'revisions' | 'bank_batches';

export function AdminPayrollPage() {
  const { activeCompanyId, companies, context } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const canManagePayroll = usePermission('payroll.manage', 'any').allowed;
  const canApprovePayroll = usePermission('payroll.approve', 'any').allowed;

  const [tab, setTab] = React.useState<PayrollTab>('periods');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [components, setComponents] = React.useState<SalaryComponent[]>([]);
  const [taxProfiles, setTaxProfiles] = React.useState<EmployeeTaxProfile[]>([]);
  const [periods, setPeriods] = React.useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = React.useState<PayrollPeriod | null>(null);
  const [records, setRecords] = React.useState<PayrollRecord[]>([]);
  const [breakdowns, setBreakdowns] = React.useState<PayrollStatutoryBreakdown[]>([]);
  const [selectedRecord, setSelectedRecord] = React.useState<PayrollRecord | null>(null);
  const [approvalHistory, setApprovalHistory] = React.useState<ApprovalStepDecisionRow[]>([]);

  const [offcycleRuns, setOffcycleRuns] = React.useState<PayrollOffcycleRun[]>([]);
  const [offboardings, setOffboardings] = React.useState<EmployeeOffboardingSummary[]>([]);
  const [revisionRuns, setRevisionRuns] = React.useState<PayrollRevisionRun[]>([]);
  const [bankBatches, setBankBatches] = React.useState<PayrollBankBatch[]>([]);

  const loadPeriodRecords = React.useCallback(async (period: PayrollPeriod | null) => {
    if (!period) {
      setRecords([]);
      setBreakdowns([]);
      setSelectedRecord(null);
      setApprovalHistory([]);
      return;
    }
    const [recs, hist, statList] = await Promise.all([
      payrollService.listPayrollRecordsByPeriod(period.id),
      period.approval_instance_id
        ? getApprovalInstanceHistory(period.approval_instance_id).catch(
            () => [] as ApprovalStepDecisionRow[],
          )
        : Promise.resolve([] as ApprovalStepDecisionRow[]),
      callOptional(
        () => payrollService.listPayrollStatutoryBreakdowns(period.id),
        [] as PayrollStatutoryBreakdown[],
      ),
    ]);
    setRecords(recs);
    setBreakdowns(statList);
    setApprovalHistory(hist);
    setSelectedRecord((prev) => recs.find((r) => r.id === prev?.id) ?? recs[0] ?? null);
  }, []);

  const loadExpansionData = React.useCallback(async () => {
    const [taxVal, offVal, offbVal, revVal, bankVal] = await Promise.all([
      callOptional(
        () => payrollService.listEmployeeTaxProfiles(activeCompanyId),
        [] as EmployeeTaxProfile[],
      ),
      callOptional(
        () => payrollService.listOffcycleRuns(activeCompanyId),
        [] as PayrollOffcycleRun[],
      ),
      callOptional(
        () => payrollService.listExecutedOffboardings(activeCompanyId),
        [] as EmployeeOffboardingSummary[],
      ),
      callOptional(
        () => payrollService.listRevisionRuns(activeCompanyId),
        [] as PayrollRevisionRun[],
      ),
      callOptional(
        () => payrollService.listBankBatches(activeCompanyId),
        [] as PayrollBankBatch[],
      ),
    ]);
    setTaxProfiles(taxVal);
    setOffcycleRuns(offVal);
    setOffboardings(offbVal);
    setRevisionRuns(revVal);
    setBankBatches(bankVal);
  }, [activeCompanyId]);

  const loadAll = React.useCallback(
    async (preferredPeriodId?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [empRes, compRes, periodRes] = await Promise.allSettled([
          canManagePayroll ? listEmployees(activeCompanyId) : Promise.resolve([] as Employee[]),
          canManagePayroll
            ? payrollService.listSalaryComponents()
            : Promise.resolve([] as SalaryComponent[]),
          payrollService.listPayrollPeriods(),
        ]);

        const errors: string[] = [];

        if (empRes.status === 'fulfilled') {
          setEmployees(empRes.value);
        } else {
          errors.push(
            empRes.reason instanceof Error
              ? empRes.reason.message
              : 'Gagal memuat daftar karyawan.',
          );
        }

        if (compRes.status === 'fulfilled') {
          setComponents(compRes.value);
        } else {
          errors.push(
            compRes.reason instanceof Error
              ? compRes.reason.message
              : 'Gagal memuat komponen gaji.',
          );
        }

        if (periodRes.status === 'fulfilled') {
          setPeriods(periodRes.value);
          const targetId = preferredPeriodId ?? selectedPeriod?.id;
          const activePer =
            periodRes.value.find((p) => p.id === targetId) ?? periodRes.value[0] ?? null;
          setSelectedPeriod(activePer);
          await loadPeriodRecords(activePer);
        } else {
          errors.push(
            periodRes.reason instanceof Error
              ? periodRes.reason.message
              : 'Gagal memuat periode payroll.',
          );
        }

        await loadExpansionData();

        if (errors.length > 0) {
          setErrorMsg(errors[0]);
        }
      } catch (err) {
        setErrorMsg(mapFriendlyError(err, 'Gagal memuat data payroll.'));
      } finally {
        setLoading(false);
      }
    },
    [activeCompanyId, canManagePayroll, loadExpansionData, loadPeriodRecords, selectedPeriod?.id],
  );

  React.useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId]);

  const handleSelectPeriod = async (p: PayrollPeriod) => {
    setSelectedPeriod(p);
    await loadPeriodRecords(p);
  };

  const finalizedPeriods = React.useMemo(
    () => periods.filter((p) => p.status === 'finalized'),
    [periods],
  );
  const finalizedOffcycleRuns = React.useMemo(
    () => offcycleRuns.filter((r) => r.status === 'finalized'),
    [offcycleRuns],
  );
  const finalizedRevisions = React.useMemo(
    () => revisionRuns.filter((r) => r.status === 'finalized'),
    [revisionRuns],
  );

  const totalGross = records.reduce((sum, r) => sum + r.gross, 0);
  const totalNet = records.reduce((sum, r) => sum + r.net, 0);
  const totalAllowances = records.reduce(
    (sum, r) => sum + r.fixed_allowance + r.meal_total + r.overtime + r.bonus,
    0,
  );
  const totalDeductions = records.reduce((sum, r) => sum + r.deduction, 0);

  const periodKpiStrip = selectedPeriod ? (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-5">
      <MetricCard
        label="Periode dipilih"
        value={selectedPeriod.period_start.slice(0, 7)}
        helper={`Status: ${selectedPeriod.status === 'finalized' ? 'Final (immutable)' : 'Draft'}`}
      />
      <MetricCard
        label="Total gross"
        value={formatCurrency(totalGross, activeCurrency)}
        helper={`${records.length} karyawan eligible`}
      />
      <MetricCard
        label="Total tunjangan"
        value={formatCurrency(totalAllowances, activeCurrency)}
        helper="Tetap, makan, lembur & bonus"
      />
      <MetricCard
        label="Total potongan"
        value={formatCurrency(totalDeductions, activeCurrency)}
        helper="Potongan simulasi manual"
      />
      <MetricCard
        label="Total net"
        value={formatCurrency(totalNet, activeCurrency)}
        helper={`Integer ${activeCurrency}`}
      />
    </div>
  ) : null;

  return (
    <AppShell role="admin" pageTitle="Payroll & Pajak">
      <div className="space-y-5">
        <PageHeader
          title="Payroll & Pajak"
          description={`Simulasi penggajian multi-entitas (${activeCurrency} · ${activeTimezone}) — non-filing & tanpa transfer bank riil.`}
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        <PayrollWorkflowStepper
          hasComponents={components.length > 0}
          hasSelectedPeriod={Boolean(selectedPeriod)}
          hasBreakdowns={breakdowns.length > 0}
          isFinalized={selectedPeriod?.status === 'finalized'}
        />

        <div
          className="border-b border-border flex gap-5 overflow-x-auto whitespace-nowrap"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'periods'}
            onClick={() => setTab('periods')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'periods'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Periode payroll
          </button>
          {canManagePayroll ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'components'}
              onClick={() => setTab('components')}
              className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'components'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Komponen gaji ({components.length})
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'offcycle'}
            onClick={() => setTab('offcycle')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'offcycle'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Off-Cycle ({offcycleRuns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'revisions'}
            onClick={() => setTab('revisions')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'revisions'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Revisi Terkontrol ({revisionRuns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bank_batches'}
            onClick={() => setTab('bank_batches')}
            className={`shrink-0 border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'bank_batches'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Bank Batch CSV ({bankBatches.length})
          </button>
        </div>

        {loading ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data payroll…
          </div>
        ) : tab === 'periods' ? (
          <PayrollPeriodsTab
            periods={periods}
            selectedPeriod={selectedPeriod}
            records={records}
            breakdowns={breakdowns}
            selectedRecord={selectedRecord}
            approvalHistory={approvalHistory}
            hasComponents={components.length > 0}
            activeCurrency={activeCurrency}
            activeTimezone={activeTimezone}
            canManagePayroll={canManagePayroll}
            canApprovePayroll={canApprovePayroll}
            kpiStrip={periodKpiStrip}
            totalNet={totalNet}
            onSelectPeriod={handleSelectPeriod}
            onSelectRecord={setSelectedRecord}
            onReloadAll={loadAll}
            onReloadPeriodRecords={loadPeriodRecords}
            onSwitchToComponentsTab={() => setTab('components')}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'components' ? (
          <SalaryComponentsTab
            employees={employees}
            components={components}
            taxProfiles={taxProfiles}
            activeCurrency={activeCurrency}
            onSaved={async () => {
              await loadAll();
            }}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'offcycle' ? (
          <PayrollOffcyclePanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            runs={offcycleRuns}
            offboardings={offboardings}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : tab === 'revisions' ? (
          <PayrollRevisionPanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            currentUserId={context?.user_id ?? null}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            finalizedPeriods={finalizedPeriods}
            initialRecordsPeriodId={selectedPeriod?.id ?? null}
            initialRecords={records}
            revisions={revisionRuns}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        ) : (
          <PayrollBankBatchPanel
            companyId={activeCompanyId ?? null}
            currency={activeCurrency}
            canManage={canManagePayroll}
            canApprove={canApprovePayroll}
            finalizedPeriods={finalizedPeriods}
            finalizedOffcycleRuns={finalizedOffcycleRuns}
            finalizedRevisions={finalizedRevisions}
            batches={bankBatches}
            onRefresh={loadExpansionData}
            onError={setErrorMsg}
            onToast={setToastMsg}
          />
        )}
      </div>
    </AppShell>
  );
}
