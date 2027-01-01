import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { PageTabs, type PageTabItem } from '@/components/common/PageTabs';
import { getApprovalInstanceHistory } from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import {
  type ComponentSubTab,
  PayrollComponentsHubTab,
} from '@/features/payroll/components/PayrollComponentsHubTab';
import {
  callOptional,
  fetchAllEmployeesPaginated,
  fetchPayrollExpansionBundle,
} from '@/features/payroll/components/payrollHelpers';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { PayrollWorkflowStepper } from '@/features/payroll/components/PayrollWorkflowStepper';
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
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  EmployeeOffboardingSummary,
  EmployeeTaxProfile,
  PayrollBankBatch,
  PayrollComponentDefinition,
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
  const [searchParams] = useSearchParams();
  const requestedPeriodParam = searchParams.get('period');
  const requestedPeriodMonth =
    requestedPeriodParam && /^\d{4}-\d{2}$/.test(requestedPeriodParam)
      ? requestedPeriodParam
      : null;
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const canManagePayroll = usePermission('payroll.manage', 'any').allowed;
  const canApprovePayroll = usePermission('payroll.approve', 'any').allowed;

  const requestedTabParam = searchParams.get('tab');
  const [tab, setTab] = React.useState<PayrollTab>(() => {
    if (requestedTabParam === 'components' || requestedTabParam === 'custom_components') {
      return 'components';
    }
    if (
      requestedTabParam === 'offcycle' ||
      requestedTabParam === 'revisions' ||
      requestedTabParam === 'bank_batches'
    ) {
      return requestedTabParam;
    }
    return 'periods';
  });
  const [componentSubTab, setComponentSubTab] = React.useState<ComponentSubTab>(() =>
    requestedTabParam === 'custom_components' ? 'custom' : 'base_tax',
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [components, setComponents] = React.useState<SalaryComponent[]>([]);
  const [customDefinitions, setCustomDefinitions] = React.useState<PayrollComponentDefinition[]>(
    [],
  );
  const [customAssignments, setCustomAssignments] = React.useState<
    EmployeeCustomPayrollComponent[]
  >([]);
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

  const loadSeqRef = React.useRef(0);
  const periodSeqRef = React.useRef(0);
  const activeCompanyIdRef = React.useRef<string | null | undefined>(activeCompanyId);
  activeCompanyIdRef.current = activeCompanyId;

  const loadPeriodRecords = React.useCallback(
    async (period: PayrollPeriod | null, expectedCompanyId?: string | null) => {
      const reqCompanyId = expectedCompanyId !== undefined ? expectedCompanyId : activeCompanyIdRef.current;
      const periodSeq = ++periodSeqRef.current;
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
      if (periodSeqRef.current !== periodSeq || activeCompanyIdRef.current !== reqCompanyId) {
        return;
      }
      setRecords(recs);
      setBreakdowns(statList);
      setApprovalHistory(hist);
      setSelectedRecord((prev) => recs.find((r) => r.id === prev?.id) ?? recs[0] ?? null);
    },
    [],
  );

  const loadExpansionData = React.useCallback(async () => {
    const reqCompanyId = activeCompanyId;
    const bundle = await fetchPayrollExpansionBundle(reqCompanyId, canManagePayroll);
    if (activeCompanyIdRef.current !== reqCompanyId) {
      return;
    }
    setTaxProfiles(bundle.taxProfiles);
    setOffcycleRuns(bundle.offcycleRuns);
    setOffboardings(bundle.offboardings);
    setRevisionRuns(bundle.revisionRuns);
    setBankBatches(bundle.bankBatches);
    setCustomDefinitions(bundle.customDefinitions);
    setCustomAssignments(bundle.customAssignments);
    setDepartments(bundle.departments);
  }, [activeCompanyId, canManagePayroll]);

  const loadAll = React.useCallback(
    async (preferredPeriodId?: string) => {
      const reqCompanyId = activeCompanyId;
      const loadSeq = ++loadSeqRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const [empRes, compRes, periodRes] = await Promise.allSettled([
          canManagePayroll
            ? fetchAllEmployeesPaginated((page, pageSize) =>
                listEmployees(reqCompanyId, { page, pageSize }),
              )
            : Promise.resolve([] as Employee[]),
          canManagePayroll
            ? payrollService.listSalaryComponents()
            : Promise.resolve([] as SalaryComponent[]),
          payrollService.listPayrollPeriods(),
        ]);

        if (loadSeqRef.current !== loadSeq || activeCompanyIdRef.current !== reqCompanyId) {
          return;
        }

        const errors: string[] = [];

        if (empRes.status === 'fulfilled') setEmployees(empRes.value);
        else errors.push(empRes.reason instanceof Error ? empRes.reason.message : 'Gagal memuat daftar karyawan.');

        if (compRes.status === 'fulfilled') setComponents(compRes.value);
        else errors.push(compRes.reason instanceof Error ? compRes.reason.message : 'Gagal memuat komponen gaji.');

        if (periodRes.status === 'fulfilled') {
          setPeriods(periodRes.value);
          const targetId = preferredPeriodId ?? selectedPeriod?.id;
          const activePer =
            periodRes.value.find((p) => p.id === targetId) ??
            (requestedPeriodMonth
              ? periodRes.value.find((p) => p.period_start.slice(0, 7) === requestedPeriodMonth)
              : undefined) ??
            periodRes.value[0] ??
            null;
          setSelectedPeriod(activePer);
          await loadPeriodRecords(activePer, reqCompanyId);
        } else {
          errors.push(periodRes.reason instanceof Error ? periodRes.reason.message : 'Gagal memuat periode payroll.');
        }

        if (loadSeqRef.current !== loadSeq || activeCompanyIdRef.current !== reqCompanyId) {
          return;
        }

        await loadExpansionData();

        if (loadSeqRef.current !== loadSeq || activeCompanyIdRef.current !== reqCompanyId) {
          return;
        }

        if (errors.length > 0) {
          setErrorMsg(errors[0]);
        }
      } catch (err) {
        if (loadSeqRef.current === loadSeq && activeCompanyIdRef.current === reqCompanyId) {
          setErrorMsg(mapFriendlyError(err, 'Gagal memuat data payroll.'));
        }
      } finally {
        if (loadSeqRef.current === loadSeq && activeCompanyIdRef.current === reqCompanyId) {
          setLoading(false);
        }
      }
    },
    [
      activeCompanyId,
      canManagePayroll,
      loadExpansionData,
      loadPeriodRecords,
      requestedPeriodMonth,
      selectedPeriod?.id,
    ],
  );

  React.useEffect(() => {
    // Clear previous entity's selected slip/period before fetching new company data
    periodSeqRef.current += 1;
    setSelectedPeriod(null);
    setSelectedRecord(null);
    setRecords([]);
    setBreakdowns([]);
    setApprovalHistory([]);
    setPeriods([]);
    setCustomDefinitions([]);
    setCustomAssignments([]);
    setErrorMsg(null);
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
        helper="Statutory, komponen kustom & manual"
      />
      <MetricCard
        label="Total net"
        value={formatCurrency(totalNet, activeCurrency)}
        helper={`Integer ${activeCurrency}`}
      />
    </div>
  ) : null;

  const tabItems = React.useMemo<PageTabItem<PayrollTab>[]>(() => {
    const isInitialLoad = loading && periods.length === 0;
    const items: PageTabItem<PayrollTab>[] = [{ id: 'periods', label: 'Periode payroll' }];
    if (canManagePayroll) {
      items.push({
        id: 'components',
        label: 'Komponen & Pajak',
        count: isInitialLoad ? '…' : components.length + customDefinitions.length,
      });
    }
    items.push(
      { id: 'offcycle', label: 'Off-Cycle', count: isInitialLoad ? '…' : offcycleRuns.length },
      {
        id: 'revisions',
        label: 'Revisi Terkontrol',
        count: isInitialLoad ? '…' : revisionRuns.length,
      },
      {
        id: 'bank_batches',
        label: 'Bank Batch CSV',
        count: isInitialLoad ? '…' : bankBatches.length,
      },
    );
    return items;
  }, [
    loading,
    periods.length,
    canManagePayroll,
    components.length,
    customDefinitions.length,
    offcycleRuns.length,
    revisionRuns.length,
    bankBatches.length,
  ]);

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
          currency={activeCurrency}
        />

        <PageTabs
          items={tabItems}
          value={tab}
          onChange={setTab}
          ariaLabel="Tab modul Payroll dan Pajak"
        />

        {loading ? (
          <div
            className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground"
            aria-busy="true"
          >
            Memuat data payroll…
          </div>
        ) : tab === 'periods' ? (
          <PayrollPeriodsTab
            activeCompanyId={activeCompanyId}
            currentUserId={context?.user_id ?? null}
            periods={periods}
            selectedPeriod={selectedPeriod}
            initialMonth={requestedPeriodMonth}
            records={records}
            breakdowns={breakdowns}
            selectedRecord={selectedRecord}
            approvalHistory={approvalHistory}
            employees={employees}
            salaryComponents={components}
            taxProfiles={taxProfiles}
            hasComponents={components.length > 0}
            activeCurrency={activeCurrency}
            activeTimezone={activeTimezone}
            activeCompanyName={activeCompany?.display_name}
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
          <PayrollComponentsHubTab
            subTab={componentSubTab}
            onSubTabChange={setComponentSubTab}
            employees={employees}
            departments={departments}
            components={components}
            taxProfiles={taxProfiles}
            customDefinitions={customDefinitions}
            customAssignments={customAssignments}
            periods={periods}
            activeCurrency={activeCurrency}
            activeTimezone={activeTimezone}
            onBaseSaved={async () => {
              await loadAll();
            }}
            onCustomReload={loadExpansionData}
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
