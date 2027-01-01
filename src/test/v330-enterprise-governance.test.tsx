import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkApprovalBar } from '@/components/common/BulkApprovalBar';
import { UnifiedHrActionQueueTab } from '@/features/approvals/components/UnifiedHrActionQueueTab';
import type { UnifiedHrQueueItem } from '@/features/approvals/components/unifiedHrQueueHelpers';
import * as approvalEngineService from '@/features/approvals/approvalEngineService';
import * as leaveService from '@/features/leaves/leaveService';
import * as overtimeService from '@/features/overtime/overtimeService';
import { PayrollPeriodsTab } from '@/features/payroll/components/PayrollPeriodsTab';
import { PayslipMobilePreview } from '@/features/payroll/components/PayslipMobilePreview';
import { getPayrollFinalizeBlockReason } from '@/features/payroll/components/payrollHelpers';
import * as payrollReadinessHelpers from '@/features/payroll/components/payrollReadinessHelpers';
import * as payrollService from '@/features/payroll/payrollService';
import {
  formatBulkApprovalSummary,
  runBulkApprovalByEmployee,
} from '@/lib/bulkApproval';
import { isOptimisticLockConflictError, mapFriendlyError } from '@/lib/friendlyErrors';
import type {
  EmployeePayslip,
  PayrollPeriod,
  PayrollPeriodGovernanceMeta,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

const CO_HQ_ID = '00000000-0000-4000-8000-000000000010';
const MAKER_UID = '11111111-1111-4111-8111-111111111111';
const CHECKER_UID = '22222222-2222-4222-8222-222222222222';

function makeDraftPeriod(overrides: Partial<PayrollPeriod> = {}): PayrollPeriod {
  return {
    id: 'per-draft-2026-08',
    company_id: CO_HQ_ID,
    period_start: '2026-08-01',
    period_end: '2026-08-31',
    status: 'draft',
    calculated_by: MAKER_UID,
    calculated_at: '2026-09-01T02:00:00Z',
    approved_by: null,
    approved_at: null,
    is_stale: false,
    stale_reason: null,
    stale_at: null,
    finalized_by: null,
    finalized_at: null,
    created_at: '2026-09-01T02:00:00Z',
    updated_at: '2026-09-01T02:00:00Z',
    ...overrides,
  };
}

function makeSampleRecord(): PayrollRecord {
  return {
    id: 'rec-gov-1',
    period_id: 'per-draft-2026-08',
    employee_id: 'emp-1',
    employee_code_snapshot: 'PI-001',
    name_snapshot: 'Andi Pratama',
    department_id: 'dept-eng',
    department_name_snapshot: 'Engineering',
    base_salary: 8_000_000,
    fixed_allowance: 1_000_000,
    meal_rate: 25_000,
    present_days: 20,
    meal_total: 500_000,
    overtime_auto: 250_000,
    overtime_manual_adjustment: 0,
    overtime: 250_000,
    bonus: 500_000,
    deduction: 650_000,
    gross: 10_250_000,
    net: 9_600_000,
    payment_status: 'unpaid',
    paid_at: null,
  };
}

describe('v3.3.0 Enterprise Governance & Traceability Upgrade', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(payrollReadinessHelpers, 'loadPayrollReadinessSignals').mockResolvedValue({
      pendingLeaves: [],
      pendingOvertimes: [],
      pendingCorrections: [],
      incompleteAttendances: [],
    });
    vi.spyOn(payrollService, 'getPayrollRecordLineItems').mockResolvedValue([]);
  });

  describe('1. Payroll Maker-Checker & Auto-STALE Guard', () => {
    it('maps PAYROLL_STALE and MAKER_CHECKER_VIOLATION to clear Indonesian messages and computes block reasons accurately', () => {
      expect(mapFriendlyError(new Error('PAYROLL_STALE: stale'))).toContain(
        'Data sumber berubah sejak perhitungan terakhir',
      );
      expect(mapFriendlyError(new Error('MAKER_CHECKER_VIOLATION: same actor'))).toContain(
        'Pemisahan tugas',
      );

      const makerDraft = makeDraftPeriod({ calculated_by: MAKER_UID, is_stale: false });
      expect(getPayrollFinalizeBlockReason(makerDraft, MAKER_UID)).toEqual(
        expect.objectContaining({ blocked: true, code: 'maker_checker' }),
      );
      expect(getPayrollFinalizeBlockReason(makerDraft, CHECKER_UID)).toEqual(
        expect.objectContaining({ blocked: false, code: null }),
      );

      const staleDraft = makeDraftPeriod({
        calculated_by: MAKER_UID,
        is_stale: true,
        stale_reason: 'Data absensi karyawan diperbarui',
      });
      expect(getPayrollFinalizeBlockReason(staleDraft, CHECKER_UID)).toEqual(
        expect.objectContaining({ blocked: true, code: 'stale' }),
      );
    });

    it('disables Finalisasi periode for Maker self-approval and enables it for a distinct Checker', async () => {
      const period = makeDraftPeriod({ calculated_by: MAKER_UID, is_stale: false });
      const govMeta: PayrollPeriodGovernanceMeta = {
        period_id: period.id,
        status: 'draft',
        calculated_by: MAKER_UID,
        calculated_at: '2026-09-01T02:00:00Z',
        calculated_by_name: 'Siti Payroll Maker',
        approved_by: null,
        approved_at: null,
        approved_by_name: null,
        is_stale: false,
        stale_reason: null,
        stale_at: null,
      };
      vi.spyOn(payrollService, 'getPayrollPeriodGovernanceMeta').mockResolvedValue([govMeta]);

      const { rerender } = render(
        <MemoryRouter>
          <PayrollPeriodsTab
            activeCompanyId={CO_HQ_ID}
            currentUserId={MAKER_UID}
            periods={[period]}
            selectedPeriod={period}
            records={[makeSampleRecord()]}
            breakdowns={[]}
            selectedRecord={makeSampleRecord()}
            approvalHistory={[]}
            hasComponents
            activeCurrency="IDR"
            activeTimezone="Asia/Makassar"
            canManagePayroll
            canApprovePayroll
            kpiStrip={null}
            totalNet={9_600_000}
            onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
            onSelectRecord={vi.fn()}
            onReloadAll={vi.fn().mockResolvedValue(undefined)}
            onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
            onSwitchToComponentsTab={vi.fn()}
            onError={vi.fn()}
            onToast={vi.fn()}
          />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(/Siti Payroll Maker/i)).toBeInTheDocument();
      });

      const finalizeBtnAsMaker = screen.getByRole('button', { name: /Finalisasi periode/i });
      expect(finalizeBtnAsMaker).toBeDisabled();
      expect(screen.getByTestId('payroll-maker-checker-block-notice')).toHaveTextContent(
        /Pembuat = Penyetuju/i,
      );

      // Re-render as a distinct authorized Checker account -> button becomes enabled
      rerender(
        <MemoryRouter>
          <PayrollPeriodsTab
            activeCompanyId={CO_HQ_ID}
            currentUserId={CHECKER_UID}
            periods={[period]}
            selectedPeriod={period}
            records={[makeSampleRecord()]}
            breakdowns={[]}
            selectedRecord={makeSampleRecord()}
            approvalHistory={[]}
            hasComponents
            activeCurrency="IDR"
            activeTimezone="Asia/Makassar"
            canManagePayroll
            canApprovePayroll
            kpiStrip={null}
            totalNet={9_600_000}
            onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
            onSelectRecord={vi.fn()}
            onReloadAll={vi.fn().mockResolvedValue(undefined)}
            onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
            onSwitchToComponentsTab={vi.fn()}
            onError={vi.fn()}
            onToast={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getByRole('button', { name: /Finalisasi periode/i })).toBeEnabled();
      expect(screen.queryByTestId('payroll-maker-checker-block-notice')).not.toBeInTheDocument();
    });

    it('renders amber Auto-STALE banner, blocks Finalisasi periode, and triggers recalculation reset on Hitung Ulang', async () => {
      const stalePeriod = makeDraftPeriod({
        calculated_by: MAKER_UID,
        is_stale: true,
        stale_reason: 'Data absensi karyawan diperbarui',
        stale_at: '2026-09-01T04:15:00Z',
      });
      const freshPeriod = makeDraftPeriod({
        calculated_by: CHECKER_UID,
        is_stale: false,
        stale_reason: null,
        stale_at: null,
      });

      vi.spyOn(payrollService, 'getPayrollPeriodGovernanceMeta').mockResolvedValue([]);
      const genSpy = vi.spyOn(payrollService, 'generatePayroll').mockResolvedValue(freshPeriod);
      const onReloadAll = vi.fn().mockResolvedValue(undefined);
      const onToast = vi.fn();

      const { rerender } = render(
        <MemoryRouter>
          <PayrollPeriodsTab
            activeCompanyId={CO_HQ_ID}
            currentUserId={CHECKER_UID}
            periods={[stalePeriod]}
            selectedPeriod={stalePeriod}
            records={[makeSampleRecord()]}
            breakdowns={[]}
            selectedRecord={makeSampleRecord()}
            approvalHistory={[]}
            hasComponents
            activeCurrency="IDR"
            activeTimezone="Asia/Makassar"
            canManagePayroll
            canApprovePayroll
            kpiStrip={null}
            totalNet={9_600_000}
            onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
            onSelectRecord={vi.fn()}
            onReloadAll={onReloadAll}
            onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
            onSwitchToComponentsTab={vi.fn()}
            onError={vi.fn()}
            onToast={onToast}
          />
        </MemoryRouter>,
      );

      const staleBanner = screen.getByTestId('payroll-stale-banner');
      expect(staleBanner).toHaveTextContent(
        /Data sumber berubah — Wajib Hitung Ulang sebelum Finalisasi/i,
      );
      expect(staleBanner).toHaveTextContent(/Data absensi karyawan diperbarui/i);
      expect(screen.getByRole('button', { name: /Finalisasi periode/i })).toBeDisabled();

      // Clicking Hitung Ulang calls generatePayroll('2026-08-01') and reloads
      fireEvent.click(within(staleBanner).getByRole('button', { name: /Hitung Ulang/i }));
      await waitFor(() => {
        expect(genSpy).toHaveBeenCalledWith('2026-08-01');
        expect(onReloadAll).toHaveBeenCalledWith(freshPeriod.id);
      });

      // After recalculation clears is_stale, amber banner disappears
      rerender(
        <MemoryRouter>
          <PayrollPeriodsTab
            activeCompanyId={CO_HQ_ID}
            currentUserId={MAKER_UID}
            periods={[freshPeriod]}
            selectedPeriod={freshPeriod}
            records={[makeSampleRecord()]}
            breakdowns={[]}
            selectedRecord={makeSampleRecord()}
            approvalHistory={[]}
            hasComponents
            activeCurrency="IDR"
            activeTimezone="Asia/Makassar"
            canManagePayroll
            canApprovePayroll
            kpiStrip={null}
            totalNet={9_600_000}
            onSelectPeriod={vi.fn().mockResolvedValue(undefined)}
            onSelectRecord={vi.fn()}
            onReloadAll={onReloadAll}
            onReloadPeriodRecords={vi.fn().mockResolvedValue(undefined)}
            onSwitchToComponentsTab={vi.fn()}
            onError={vi.fn()}
            onToast={onToast}
          />
        </MemoryRouter>,
      );

      expect(screen.queryByTestId('payroll-stale-banner')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Finalisasi periode/i })).toBeEnabled();
    });

    it('migration 0047 enforces SECURITY DEFINER, SET search_path = "", REVOKE/GRANT, Maker-Checker, Auto-STALE, and PostgREST reload', () => {
      const sqlPath = path.resolve(
        process.cwd(),
        'supabase/migrations/0047_v330_payroll_maker_checker_and_stale.sql',
      );
      const sql = fs.readFileSync(sqlPath, 'utf8');
      expect(sql).toContain("SET search_path = ''");
      expect(sql).toContain('SECURITY DEFINER');
      expect(sql).toContain('REVOKE ALL ON FUNCTION');
      expect(sql).toContain('GRANT EXECUTE ON FUNCTION');
      expect(sql).toContain('PAYROLL_STALE');
      expect(sql).toContain('MAKER_CHECKER_VIOLATION');
      expect(sql).toContain('CONFLICT_ALREADY_DECIDED');
      expect(sql).toContain('p_expected_updated_at');
      expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
      expect(sql).not.toContain('pg_catalog.trim(');
    });
  });

  describe('2. Optimistic Locking on Single & Bulk Approvals', () => {
    it('classifies CONFLICT_ALREADY_DECIDED as conflict without aborting valid peer items in batch', async () => {
      expect(
        isOptimisticLockConflictError(new Error('CONFLICT_ALREADY_DECIDED: already decided')),
      ).toBe(true);
      expect(isOptimisticLockConflictError(new Error('PERIOD_FINALIZED'))).toBe(false);

      const batchItems = [
        { id: 'req-1', empId: 'emp-1', label: 'Cuti · Andi' },
        { id: 'req-2', empId: 'emp-2', label: 'Lembur · Budi' },
        { id: 'req-3', empId: 'emp-3', label: 'Cuti · Citra (konflik)' },
      ];

      const result = await runBulkApprovalByEmployee(
        batchItems,
        (it) => it.empId,
        (it) => it.label,
        async (it) => {
          if (it.id === 'req-3') {
            throw new Error(
              'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.',
            );
          }
          return { ok: true };
        },
      );

      expect(result.total).toBe(3);
      expect(result.applied).toBe(2);
      expect(result.succeeded).toBe(2);
      expect(result.conflicts).toHaveLength(1);
      expect(result.conflicts?.[0].label).toBe('Cuti · Citra (konflik)');
      expect(result.failed).toHaveLength(0);

      expect(formatBulkApprovalSummary(result, 'approved', 'pengajuan')).toBe(
        '2 pengajuan disetujui, 1 dilewati karena sudah diproses pengguna lain.',
      );
    });

    it('BulkApprovalBar renders partial conflict summary and skipped items distinctly', async () => {
      const onConfirmBulk = vi.fn().mockResolvedValue({
        total: 3,
        applied: 2,
        succeeded: 2,
        conflicts: [
          {
            item: { id: 'req-3' },
            label: 'Izin & Cuti · Citra',
            reason: 'Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.',
            kind: 'conflict',
          },
        ],
        failed: [],
      });

      render(
        <BulkApprovalBar
          selectedCount={3}
          itemLabel="pengajuan"
          onClearSelection={vi.fn()}
          onConfirmBulk={onConfirmBulk}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(3\)/i }));
      fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui \(3\)/i }));

      await waitFor(() => {
        expect(
          screen.getByText(
            '2 pengajuan disetujui, 1 dilewati karena sudah diproses pengguna lain.',
          ),
        ).toBeInTheDocument();
      });

      const conflictPanel = screen.getByTestId('bulk-approval-conflicts');
      expect(within(conflictPanel).getByText('Izin & Cuti · Citra')).toBeInTheDocument();
    });

    it('UnifiedHrActionQueueTab sends expectedUpdatedAt, reports partial conflict summary, and auto-refreshes', async () => {
      const leaveSpy = vi
        .spyOn(leaveService, 'reviewLeaveRequest')
        .mockResolvedValue({} as never);
      const overtimeSpy = vi
        .spyOn(overtimeService, 'reviewOvertimeRequest')
        .mockRejectedValue(
          new Error(
            'CONFLICT_ALREADY_DECIDED: Pengajuan sudah diperbarui atau diputuskan oleh pengguna lain.',
          ),
        );
      const engineSpy = vi
        .spyOn(approvalEngineService, 'processApprovalAction')
        .mockResolvedValue({ overall_status: 'approved' });

      const queueItems: UnifiedHrQueueItem[] = [
        {
          key: 'leave:lv-1',
          id: 'lv-1',
          module: 'leave',
          moduleLabel: 'Izin & Cuti',
          employeeId: 'emp-1',
          employeeName: 'Andi Pratama',
          employeeCode: 'PI-001',
          departmentName: 'Engineering',
          dateLabel: '10 Sep 2026',
          durationLabel: 'Cuti Tahunan · 1 hr kerja',
          reason: 'Urusan keluarga',
          approvalInstanceId: null,
          collisionCount: 0,
          createdAt: '2026-09-01T01:00:00Z',
          updatedAt: '2026-09-01T01:05:00Z',
        },
        {
          key: 'leave:lv-2',
          id: 'lv-2',
          module: 'leave',
          moduleLabel: 'Izin & Cuti',
          employeeId: 'emp-2',
          employeeName: 'Budi Santoso',
          employeeCode: 'PI-002',
          departmentName: 'Operations',
          dateLabel: '11 Sep 2026',
          durationLabel: 'Sakit · 1 hr kerja',
          reason: 'Demam tinggi',
          approvalInstanceId: 'inst-lv-2',
          collisionCount: 0,
          createdAt: '2026-09-01T02:00:00Z',
          updatedAt: '2026-09-01T02:10:00Z',
        },
        {
          key: 'overtime:ot-3',
          id: 'ot-3',
          module: 'overtime',
          moduleLabel: 'Lembur',
          employeeId: 'emp-3',
          employeeName: 'Citra Dewi',
          employeeCode: 'PI-003',
          departmentName: 'Finance',
          dateLabel: '12 Sep 2026',
          durationLabel: '2,0 jam (120 mnt)',
          reason: 'Tutup buku bulanan',
          approvalInstanceId: null,
          collisionCount: 0,
          createdAt: '2026-09-01T03:00:00Z',
          updatedAt: '2026-09-01T03:15:00Z',
        },
      ];

      const onChanged = vi.fn().mockResolvedValue(undefined);
      const onToast = vi.fn();

      render(
        <UnifiedHrActionQueueTab
          items={queueItems}
          loading={false}
          onChanged={onChanged}
          onError={vi.fn()}
          onToast={onToast}
        />,
      );

      fireEvent.click(screen.getByLabelText(/Pilih semua/i));
      fireEvent.click(screen.getByRole('button', { name: /Setujui Terpilih \(3\)/i }));
      fireEvent.click(screen.getByRole('button', { name: /Konfirmasi Setujui \(3\)/i }));

      await waitFor(() => {
        expect(leaveSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            leaveId: 'lv-1',
            decision: 'approved',
            expectedUpdatedAt: '2026-09-01T01:05:00Z',
          }),
        );
        expect(engineSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            instanceId: 'inst-lv-2',
            action: 'approved',
            expectedUpdatedAt: '2026-09-01T02:10:00Z',
          }),
        );
        expect(overtimeSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            overtimeId: 'ot-3',
            decision: 'approved',
            expectedUpdatedAt: '2026-09-01T03:15:00Z',
          }),
        );
        expect(onToast).toHaveBeenCalledWith(
          '2 pengajuan disetujui, 1 dilewati karena sudah diproses pengguna lain.',
        );
        expect(onChanged).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('3. Explainable Payslip — Source Trace, Rule Version & Audit Footer (IDR & SGD)', () => {
    it('renders IDR explainable payslip with prorata trace, approved overtime, custom component metadata, PPh 21 TER (PMK 168/2023) + BPJS, and Maker/Checker audit footer without iframe', () => {
      const idrSlip: EmployeePayslip = {
        id: 'rec-id-1',
        period_id: 'per-id-1',
        period_start: '2026-07-01',
        period_end: '2026-07-31',
        finalized_at: '2026-08-01T04:30:00Z',
        employee_code_snapshot: 'PI-001',
        name_snapshot: 'Andi Pratama',
        department_name_snapshot: 'Engineering',
        base_salary: 4_129_032,
        fixed_allowance: 516_129,
        meal_rate: 25_000,
        present_days: 12,
        meal_total: 300_000,
        overtime_auto: 220_000,
        overtime_manual_adjustment: 0,
        overtime: 220_000,
        bonus: 500_000,
        deduction: 380_000,
        gross: 5_665_161,
        net: 5_285_161,
        payment_status: 'paid',
        paid_at: '2026-08-02T05:00:00Z',
      };

      const idrBreakdown: PayrollStatutoryBreakdown = {
        id: 'psb-id-1',
        company_id: CO_HQ_ID,
        period_id: 'per-id-1',
        payroll_record_id: 'rec-id-1',
        employee_id: 'emp-1',
        prorata_factor: 0.516129,
        active_contract_days: 16,
        total_period_days: 31,
        prorated_base_salary: 4_129_032,
        prorated_fixed_allowance: 516_129,
        attendance_locked_period_id: null,
        post_lock_adjustments_applied: 0,
        country_code: 'ID',
        ter_category: 'A',
        tax_rate_pct: 0.75,
        pph21_amount: 42_489,
        bpjs_kes_employee: 46_452,
        bpjs_kes_employer: 185_806,
        bpjs_tk_jht_employee: 92_903,
        bpjs_tk_jht_employer: 171_871,
        bpjs_tk_jp_employee: 46_452,
        bpjs_tk_jp_employer: 92_903,
        bpjs_tk_jkk_employer: 11_148,
        bpjs_tk_jkm_employer: 13_935,
        sg_cpf_employee: 0,
        sg_cpf_employer: 0,
        total_employee_statutory: 228_296,
        total_employer_statutory: 475_663,
      };

      const lineItems: PayrollRecordLineItem[] = [
        {
          id: 'li-1',
          company_id: CO_HQ_ID,
          payroll_record_id: 'rec-id-1',
          component_definition_id: 'def-1',
          code: 'TUNJ_JABATAN',
          name: 'Tunjangan Jabatan',
          category: 'earning',
          calc_mode: 'fixed',
          is_taxable: true,
          is_bpjs_basis: true,
          quantity: 1,
          unit_amount: 500_000,
          total_amount: 500_000,
          created_at: '2026-08-01T00:00:00Z',
        },
      ];

      const govMeta: PayrollPeriodGovernanceMeta = {
        period_id: 'per-id-1',
        status: 'finalized',
        calculated_by: MAKER_UID,
        calculated_at: '2026-08-01T02:00:00Z',
        calculated_by_name: 'Siti Payroll Maker',
        approved_by: CHECKER_UID,
        approved_at: '2026-08-01T04:30:00Z',
        approved_by_name: 'Budi Finance Checker',
        is_stale: false,
        stale_reason: null,
        stale_at: null,
      };

      const { container } = render(
        <PayslipMobilePreview
          slip={idrSlip}
          currency="IDR"
          entityName="PeopleInsight HQ"
          breakdown={idrBreakdown}
          lineItems={lineItems}
          periodStatus="finalized"
          governanceMeta={govMeta}
          activeTimezone="Asia/Makassar"
        />,
      );

      expect(container.querySelector('iframe')).toBeNull();
      const preview = screen.getByTestId('mobile-payslip-preview');

      // Source traces on key rows
      expect(within(preview).getByText(/Prorata 16\/31 hari kerja \(51,6%\)/i)).toBeInTheDocument();
      expect(within(preview).getByText(/12 hari hadir/i)).toBeInTheDocument();
      expect(
        within(preview).getByText(/Sumber: lembur disetujui & terverifikasi absensi/i),
      ).toBeInTheDocument();
      expect(within(preview).getByText(/PPh 21 TER \(PMK 168\/2023\)/i)).toBeInTheDocument();
      expect(within(preview).getAllByText(/Aturan: BPJS/i).length).toBeGreaterThanOrEqual(3);

      // Audit trace footer
      const footer = screen.getByTestId('payslip-audit-footer');
      expect(within(footer).getByText(/2026-07 · IDR/i)).toBeInTheDocument();
      expect(within(footer).getByText(/Final \(Terkunci\)/i)).toBeInTheDocument();
      expect(within(footer).getByText(/Maker: Siti Payroll Maker/i)).toBeInTheDocument();
      expect(within(footer).getByText(/Checker: Budi Finance Checker/i)).toBeInTheDocument();
      expect(within(footer).getByText(/PMK 168\/2023 \+ BPJS/i)).toBeInTheDocument();
    });

    it('renders SGD explainable payslip with CPF Statutory rule label and Simulasi Draft audit footer without iframe', () => {
      const sgdSlip: EmployeePayslip = {
        id: 'rec-sg-1',
        period_id: 'per-sg-1',
        period_start: '2026-08-01',
        period_end: '2026-08-31',
        finalized_at: null,
        employee_code_snapshot: 'SG-001',
        name_snapshot: 'Wei Lin Tan',
        department_name_snapshot: 'Regional Operations',
        base_salary: 5_000,
        fixed_allowance: 500,
        meal_rate: 15,
        present_days: 20,
        meal_total: 300,
        overtime: 0,
        bonus: 0,
        deduction: 1_100,
        gross: 5_800,
        net: 4_700,
        payment_status: 'unpaid',
        paid_at: null,
      };

      const sgdBreakdown: PayrollStatutoryBreakdown = {
        id: 'psb-sg-1',
        company_id: 'co-sg',
        period_id: 'per-sg-1',
        payroll_record_id: 'rec-sg-1',
        employee_id: 'emp-sg-1',
        prorata_factor: 1,
        active_contract_days: 31,
        total_period_days: 31,
        prorated_base_salary: 5_000,
        prorated_fixed_allowance: 500,
        attendance_locked_period_id: null,
        post_lock_adjustments_applied: 0,
        country_code: 'SG',
        ter_category: null,
        tax_rate_pct: 20,
        pph21_amount: 0,
        bpjs_kes_employee: 0,
        bpjs_kes_employer: 0,
        bpjs_tk_jht_employee: 0,
        bpjs_tk_jht_employer: 0,
        bpjs_tk_jp_employee: 0,
        bpjs_tk_jp_employer: 0,
        bpjs_tk_jkk_employer: 0,
        bpjs_tk_jkm_employer: 0,
        sg_cpf_employee: 1_100,
        sg_cpf_employer: 935,
        total_employee_statutory: 1_100,
        total_employer_statutory: 935,
      };

      const { container } = render(
        <PayslipMobilePreview
          slip={sgdSlip}
          currency="SGD"
          entityName="PeopleInsight Singapore"
          breakdown={sgdBreakdown}
          periodStatus="draft"
          activeTimezone="Asia/Singapore"
        />,
      );

      expect(container.querySelector('iframe')).toBeNull();
      const preview = screen.getByTestId('mobile-payslip-preview');
      expect(within(preview).getByText(/CPF Statutory \(Karyawan\)/i)).toBeInTheDocument();
      expect(within(preview).getByText(/Aturan: CPF Statutory/i)).toBeInTheDocument();

      const footer = screen.getByTestId('payslip-audit-footer');
      expect(within(footer).getByText(/2026-08 · SGD/i)).toBeInTheDocument();
      expect(within(footer).getByText(/Simulasi Draft/i)).toBeInTheDocument();
      expect(within(footer).getByText(/CPF Statutory/i)).toBeInTheDocument();
    });
  });
});
