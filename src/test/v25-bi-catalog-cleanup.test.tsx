import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildReportCatalog } from '@/features/data-management/components/reportCatalog';
import { ReportsExportTab } from '@/features/data-management/components/ReportsExportTab';
import {
  buildContractExpiryReportRows,
  buildDailyAttendanceExceptionRows,
  runContractExpiryReport,
  runDailyAttendanceExceptionsReport,
} from '@/features/data-management/customReportService';

const mockGetHrReport = vi.fn();
const mockLogReportExport = vi.fn();
const mockRunDailyExceptions = vi.fn();
const mockRunContractExpiry = vi.fn();
const mockTriggerCsvDownload = vi.fn();
const mockTriggerXlsxDownload = vi.fn();
const mockTriggerReportPdfDownload = vi.fn();

vi.mock('@/features/analytics/analyticsService', () => ({
  getHrReport: (...args: unknown[]) => mockGetHrReport(...args),
  logReportExport: (...args: unknown[]) => mockLogReportExport(...args),
}));

vi.mock('@/features/data-management/customReportService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/data-management/customReportService')>();
  return {
    ...actual,
    runDailyAttendanceExceptionsReport: (...args: unknown[]) => mockRunDailyExceptions(...args),
    runContractExpiryReport: (...args: unknown[]) => mockRunContractExpiry(...args),
  };
});

vi.mock('@/lib/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/csv')>();
  return {
    ...actual,
    triggerCsvDownload: (...args: unknown[]) => mockTriggerCsvDownload(...args),
  };
});

vi.mock('@/lib/xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/xlsx')>();
  return {
    ...actual,
    triggerXlsxDownload: (...args: unknown[]) => mockTriggerXlsxDownload(...args),
  };
});

vi.mock('@/lib/reportPdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/reportPdf')>();
  return {
    ...actual,
    triggerReportPdfDownload: (...args: unknown[]) => mockTriggerReportPdfDownload(...args),
  };
});

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('v2.5 Sprint BI-3 — Report Catalog Expansion & Legacy Workforce Cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetHrReport.mockResolvedValue([]);
    mockLogReportExport.mockResolvedValue(undefined);
    mockRunDailyExceptions.mockResolvedValue([
      {
        work_date: '2026-12-23',
        employee_code: 'PI-001',
        full_name: 'Andi Pratama',
        department_name: 'ENG',
        exception_type: 'Terlambat',
        check_in_local: '08:25',
        late_minutes: 25,
      },
    ]);
    mockRunContractExpiry.mockResolvedValue([
      {
        employee_code: 'PI-002',
        full_name: 'Budi Santoso',
        department_name: 'OPS',
        contract_type_label: 'Probation',
        contract_number: 'CTR-002',
        end_date: '2027-01-15',
        days_remaining: 19,
      },
    ]);
  });

  it('1. Registers daily_attendance_exceptions and contract_expiry in reportCatalog with exact RBAC categories and privacy-safe columns (13 total templates)', () => {
    const fullCatalog = buildReportCatalog({
      activeTimezone: 'Asia/Makassar',
      repStart: '2026-12-01',
      repEnd: '2026-12-27',
      canReportEmployees: true,
      canReportOrg: true,
      canReportAttendance: true,
      canReportLeave: true,
      canReportOvertime: true,
      canReportPayroll: true,
      canReportManagement: true,
    });

    expect(fullCatalog).toHaveLength(13);

    const dailyEx = fullCatalog.find((r) => r.type === 'daily_attendance_exceptions');
    expect(dailyEx).toBeDefined();
    expect(dailyEx?.category).toBe('attendance');
    expect(dailyEx?.allowed).toBe(true);
    expect(dailyEx?.columns.map((c) => c.key)).not.toContain('latitude');
    expect(dailyEx?.columns.map((c) => c.key)).not.toContain('longitude');
    expect(dailyEx?.columns.map((c) => c.key)).not.toContain('reason');

    const contractRep = fullCatalog.find((r) => r.type === 'contract_expiry');
    expect(contractRep).toBeDefined();
    expect(contractRep?.category).toBe('employee');
    expect(contractRep?.allowed).toBe(true);
    expect(contractRep?.columns.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'employee_code',
        'full_name',
        'department_name',
        'contract_type_label',
        'end_date',
        'days_remaining',
      ]),
    );

    // RBAC enforcement: attendance-only viewer sees daily_attendance_exceptions but NOT contract_expiry
    const attendanceOnly = buildReportCatalog({
      activeTimezone: 'Asia/Makassar',
      repStart: '2026-12-01',
      repEnd: '2026-12-27',
      canReportEmployees: false,
      canReportOrg: false,
      canReportAttendance: true,
      canReportLeave: false,
      canReportOvertime: false,
      canReportPayroll: false,
      canReportManagement: false,
    });
    expect(attendanceOnly.find((r) => r.type === 'daily_attendance_exceptions')?.allowed).toBe(true);
    expect(attendanceOnly.find((r) => r.type === 'contract_expiry')?.allowed).toBe(false);
  });

  it('2. Maps daily attendance exceptions accurately (Belum Hadir & Terlambat, excluding approved leaves) and handles 0 exceptions cleanly', () => {
    const employees = [
      {
        id: 'e1',
        employee_code: 'PI-001',
        full_name: 'Andi Pratama',
        department_id: 'd1',
        department: { name: 'ENG' },
        hire_date: '2025-01-01',
        end_date: null,
        status: 'active' as const,
      },
      {
        id: 'e2',
        employee_code: 'PI-002',
        full_name: 'Budi Santoso',
        department_id: 'd1',
        department: { name: 'ENG' },
        hire_date: '2025-01-01',
        end_date: null,
        status: 'active' as const,
      },
      {
        id: 'e3',
        employee_code: 'PI-003',
        full_name: 'Citra Dewi',
        department_id: 'd2',
        department: { name: 'OPS' },
        hire_date: '2025-01-01',
        end_date: null,
        status: 'active' as const,
      },
      {
        id: 'e4',
        employee_code: 'PI-004',
        full_name: 'Darma Putra',
        department_id: 'd2',
        department: { name: 'OPS' },
        hire_date: '2025-01-01',
        end_date: null,
        status: 'active' as const,
      },
    ];

    // 2026-12-23 is Wednesday
    const rows = buildDailyAttendanceExceptionRows({
      employees,
      attendances: [
        {
          employee_id: 'e1',
          work_date: '2026-12-23',
          check_in_at: '2026-12-23T00:25:00Z', // 08:25 WITA
          late_minutes: 25,
        },
        {
          employee_id: 'e2',
          work_date: '2026-12-23',
          check_in_at: '2026-12-22T23:55:00Z', // On time
          late_minutes: 0,
        },
      ],
      approvedLeaves: [
        {
          employee_id: 'e3',
          start_date: '2026-12-22',
          end_date: '2026-12-24',
        },
      ],
      startDate: '2026-12-23',
      endDate: '2026-12-23',
      timezone: 'Asia/Makassar',
      todayIso: '2026-12-27',
    });

    // e1 = Terlambat (25m), e2 = On time (excluded), e3 = Approved leave (excluded), e4 = Belum Hadir
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      work_date: '2026-12-23',
      employee_code: 'PI-004',
      full_name: 'Darma Putra',
      department_name: 'OPS',
      exception_type: 'Belum Hadir',
      late_minutes: 0,
    });
    expect(rows[1]).toMatchObject({
      work_date: '2026-12-23',
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_name: 'ENG',
      exception_type: 'Terlambat',
      late_minutes: 25,
    });
    // Zero GPS or sensitive medical fields leaked
    expect(rows[1]).not.toHaveProperty('in_accuracy_m');
    expect(rows[1]).not.toHaveProperty('reason');

    // Zero exception case: everyone on time
    const zeroRows = buildDailyAttendanceExceptionRows({
      employees: [employees[1]],
      attendances: [
        {
          employee_id: 'e2',
          work_date: '2026-12-23',
          check_in_at: '2026-12-22T23:55:00Z',
          late_minutes: 0,
        },
      ],
      approvedLeaves: [],
      startDate: '2026-12-23',
      endDate: '2026-12-23',
      timezone: 'Asia/Makassar',
      todayIso: '2026-12-27',
    });
    expect(zeroRows).toEqual([]);
  });

  it('3. Maps contract_expiry rows from employee_contracts & employees.end_date and handles 0 expiring contracts cleanly', () => {
    const rows = buildContractExpiryReportRows({
      contracts: [
        {
          id: 'c1',
          employee_id: 'e1',
          contract_number: 'CTR-001',
          contract_type: 'probation',
          status: 'active',
          valid_from: '2026-10-01',
          valid_to: '2027-01-15',
        },
        {
          id: 'c2',
          employee_id: 'e2',
          contract_number: 'CTR-002',
          contract_type: 'contract',
          status: 'active',
          valid_from: '2026-01-01',
          valid_to: '2027-06-01', // > 60d from 2026-12-27
        },
      ],
      employees: [
        {
          id: 'e1',
          employee_code: 'PI-001',
          full_name: 'Andi Pratama',
          department_id: 'd1',
          employment_type: 'contract',
          end_date: null,
          department: { name: 'ENG' },
        },
        {
          id: 'e2',
          employee_code: 'PI-002',
          full_name: 'Budi Santoso',
          department_id: 'd2',
          employment_type: 'contract',
          end_date: null,
          department: { name: 'OPS' },
        },
        {
          id: 'e3',
          employee_code: 'PI-003',
          full_name: 'Citra Dewi',
          department_id: 'd1',
          employment_type: 'intern',
          end_date: '2027-01-06',
          department: { name: 'ENG' },
        },
      ],
      startDate: null,
      endDate: null,
      todayIso: '2026-12-27',
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      employee_code: 'PI-003',
      contract_type_label: 'Magang',
      end_date: '2027-01-06',
      days_remaining: 10,
    });
    expect(rows[1]).toMatchObject({
      employee_code: 'PI-001',
      contract_type_label: 'Probation',
      contract_number: 'CTR-001',
      end_date: '2027-01-15',
      days_remaining: 19,
    });

    // Zero expiring case
    const emptyRows = buildContractExpiryReportRows({
      contracts: [],
      employees: [
        {
          id: 'e2',
          employee_code: 'PI-002',
          full_name: 'Budi Santoso',
          department_id: 'd2',
          employment_type: 'permanent',
          end_date: null,
          department: { name: 'OPS' },
        },
      ],
      startDate: null,
      endDate: null,
      todayIso: '2026-12-27',
    });
    expect(emptyRows).toEqual([]);
  });

  it('4. ReportsExportTab runs preview, CSV, XLSX, PDF and logs ReportExportLog for both new templates', async () => {
    const onRefreshLogs = vi.fn().mockResolvedValue(undefined);
    const onError = vi.fn();
    const onToast = vi.fn();

    render(
      <ReportsExportTab
        departments={[]}
        exportLogs={[]}
        activeCompanyId="co-hq"
        activeCompanyName="PeopleInsight HQ"
        activeCurrency="IDR"
        activeTimezone="Asia/Makassar"
        todayIso="2026-12-27"
        canReportEmployees
        canReportOrg
        canReportAttendance
        canReportLeave
        canReportOvertime
        canReportPayroll
        canReportManagement
        onRefreshLogs={onRefreshLogs}
        onError={onError}
        onToast={onToast}
      />,
    );

    const dailyTitle = screen.getByText('Exception Kehadiran Harian — Belum Hadir & Terlambat');
    const dailyCard = dailyTitle.closest('div')?.parentElement as HTMLElement;
    expect(dailyCard).toBeTruthy();

    // Preview daily_attendance_exceptions
    fireEvent.click(within(dailyCard).getByRole('button', { name: /Pratinjau/i }));
    await waitFor(() => {
      expect(mockRunDailyExceptions).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Pratinjau: Exception Kehadiran Harian/i)).toBeInTheDocument();
      expect(mockLogReportExport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportType: 'daily_attendance_exceptions',
          exportFormat: 'preview',
          rowCount: 1,
        }),
      );
    });

    // Export CSV, XLSX, PDF for contract_expiry
    const contractTitle = screen.getByText('Jadwal Berakhir Kontrak & Probation');
    const contractCard = contractTitle.closest('div')?.parentElement as HTMLElement;
    fireEvent.click(within(contractCard).getByRole('button', { name: /Ekspor/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /CSV \(\.csv\)/i }));

    await waitFor(() => {
      expect(mockRunContractExpiry).toHaveBeenCalledTimes(1);
      expect(mockTriggerCsvDownload).toHaveBeenCalledTimes(1);
      expect(mockLogReportExport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportType: 'contract_expiry',
          exportFormat: 'csv',
          rowCount: 1,
        }),
      );
    });

    fireEvent.click(within(contractCard).getByRole('button', { name: /Ekspor/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Excel \(\.xlsx\)/i }));
    await waitFor(() => {
      expect(mockTriggerXlsxDownload).toHaveBeenCalledTimes(1);
      expect(mockLogReportExport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportType: 'contract_expiry',
          exportFormat: 'xlsx',
          rowCount: 1,
        }),
      );
    });

    fireEvent.click(within(dailyCard).getByRole('button', { name: /Ekspor/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /PDF \(\.pdf\)/i }));
    await waitFor(() => {
      expect(mockTriggerReportPdfDownload).toHaveBeenCalledTimes(1);
      expect(mockLogReportExport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportType: 'daily_attendance_exceptions',
          exportFormat: 'pdf',
          rowCount: 1,
        }),
      );
    });

    // Verify exported helper functions exist
    expect(typeof runDailyAttendanceExceptionsReport).toBe('function');
    expect(typeof runContractExpiryReport).toBe('function');
  });

  it('5. Removes legacy AdminWorkforceAnalyticsPage.tsx with zero broken imports while preserving /admin/workforce-analytics redirect', () => {
    const legacyFile = resolve(
      process.cwd(),
      'src/features/analytics/AdminWorkforceAnalyticsPage.tsx',
    );
    expect(existsSync(legacyFile)).toBe(false);

    const routerSrc = readFileSync(resolve(process.cwd(), 'src/app/router.tsx'), 'utf8');
    expect(routerSrc).toContain('path="/admin/workforce-analytics"');
    expect(routerSrc).toContain('/admin/analytics?tab=workforce');

    const allFiles = [
      ...walkSourceFiles(resolve(process.cwd(), 'src')),
      ...walkSourceFiles(resolve(process.cwd(), 'tests')),
    ].filter((f) => !f.endsWith('v25-bi-catalog-cleanup.test.tsx'));

    const brokenImports = allFiles.filter((filePath) => {
      const content = readFileSync(filePath, 'utf8');
      return /AdminWorkforceAnalyticsPage/.test(content);
    });

    expect(brokenImports).toEqual([]);
  });
});
