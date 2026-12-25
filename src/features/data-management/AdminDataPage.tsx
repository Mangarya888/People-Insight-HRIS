import * as React from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Play,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { MetricCard } from '@/components/common/MetricCard';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type EtlRun,
  getHrReport,
  type HrReportType,
  importEmployeeRows,
  listEtlRuns,
  listReportExportLogs,
  logReportExport,
  refreshAttendanceFactsV2,
  type ReportExportLog,
} from '@/features/analytics/analyticsService';
import { useAuth } from '@/features/auth/useAuth';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';
import { usePermission } from '@/features/rbac/usePermission';
import {
  buildSafeCsv,
  IMPORT_REQUIRED_HEADERS,
  type ParsedCsvImportRow,
  previewEmployeeImportCsv,
  triggerCsvDownload,
} from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone, getTodayWitaISO } from '@/lib/geo';
import { type PdfReportColumn, triggerReportPdfDownload } from '@/lib/reportPdf';
import { buildSafeXlsxBytes, triggerXlsxDownload } from '@/lib/xlsx';
import type { Department, Employee } from '@/types/domain';

type ReportCategory =
  | 'all'
  | 'employee'
  | 'attendance'
  | 'leave'
  | 'overtime'
  | 'payroll'
  | 'management';

interface ReportDefinition {
  type: HrReportType;
  category: Exclude<ReportCategory, 'all'>;
  allowed: boolean;
  title: string;
  desc: string;
  columns: PdfReportColumn[];
  fileBase: string;
}

const PREVIEW_PAGE_SIZE = 10;

export function AdminDataPage() {
  const { activeCompanyId, companies } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId);
  const activeCurrency = activeCompany?.currency ?? 'IDR';
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const canCreateEmp = usePermission('employee.create', 'any').allowed;
  const canManageEmp = usePermission('employee.manage', 'any').allowed;
  const canImport = canCreateEmp && canManageEmp;
  const canRunEtl = usePermission('attendance.manage', 'any').allowed;
  const canExportReports = usePermission('reports.export', 'any').allowed;
  const canReportEmployees = usePermission('employee.view', 'any').allowed;
  const canReportOrg = usePermission('organization.view', 'any').allowed;
  const canReportAttendance = usePermission('attendance.view', 'any').allowed;
  const canReportLeave = usePermission('leave.view', 'any').allowed;
  const canReportOvertimeView = usePermission('overtime.view', 'any').allowed;
  const canReportOvertimeApprove = usePermission('overtime.approve', 'any').allowed;
  const canReportOvertime = canReportOvertimeView || canReportOvertimeApprove;
  const canReportPayrollView = usePermission('payroll.view', 'any').allowed;
  const canReportPayrollApprove = usePermission('payroll.approve', 'any').allowed;
  const canReportPayroll = canReportPayrollView || canReportPayrollApprove;
  const canReportManagement = usePermission('reports.view', 'any').allowed;

  const todayWita = getTodayWitaISO();
  const [tab, setTab] = React.useState<'import' | 'etl' | 'reports'>(
    canImport ? 'import' : canRunEtl ? 'etl' : 'reports',
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  // Import CSV state
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [previewRows, setPreviewRows] = React.useState<ParsedCsvImportRow[]>([]);
  const [headerError, setHeaderError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

  // ETL & Admin Operations state
  const [etlMode, setEtlMode] = React.useState<'incremental' | 'full'>('incremental');
  const [etlStart, setEtlStart] = React.useState('2026-11-01');
  const [etlEnd, setEtlEnd] = React.useState(todayWita);
  const [runningEtl, setRunningEtl] = React.useState(false);
  const [retryingRunId, setRetryingRunId] = React.useState<string | null>(null);
  const [showFullRefreshConfirm, setShowFullRefreshConfirm] = React.useState(false);
  const [selectedFailedRun, setSelectedFailedRun] = React.useState<EtlRun | null>(null);
  const [etlRuns, setEtlRuns] = React.useState<EtlRun[]>([]);

  // Reporting & Export Center state
  const [repCategory, setRepCategory] = React.useState<ReportCategory>('all');
  const [repDeptId, setRepDeptId] = React.useState('');
  const [repStart, setRepStart] = React.useState('2026-11-01');
  const [repEnd, setRepEnd] = React.useState(todayWita);
  const [exportingKey, setExportingKey] = React.useState<string | null>(null);
  const [exportLogs, setExportLogs] = React.useState<ReportExportLog[]>([]);

  // In-app report preview state (paginated)
  const [previewReport, setPreviewReport] = React.useState<{
    def: ReportDefinition;
    rows: Record<string, unknown>[];
    page: number;
  } | null>(null);

  const loadMetaAndRuns = React.useCallback(async () => {
    try {
      const [depts, emps, runs, logs] = await Promise.all([
        canImport || canExportReports
          ? listDepartments().catch(() => [] as Department[])
          : Promise.resolve([] as Department[]),
        canImport ? listEmployees(activeCompanyId) : Promise.resolve([] as Employee[]),
        canRunEtl ? listEtlRuns() : Promise.resolve([] as EtlRun[]),
        canExportReports
          ? listReportExportLogs().catch(() => [] as ReportExportLog[])
          : Promise.resolve([] as ReportExportLog[]),
      ]);
      setDepartments(depts);
      setEmployees(emps);
      setEtlRuns(runs);
      setExportLogs(logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat metadata manajemen data.');
    }
  }, [activeCompanyId, canExportReports, canImport, canRunEtl]);

  React.useEffect(() => {
    void loadMetaAndRuns();
  }, [loadMetaAndRuns]);

  const handleDownloadTemplate = () => {
    const csv = buildSafeCsv(
      [...IMPORT_REQUIRED_HEADERS],
      [
        {
          employee_code: 'PI-101',
          full_name: 'Contoh Karyawan',
          department_code: 'ENG',
          position: 'Software Engineer',
          hire_date: '2026-02-02',
          employment_type: 'permanent',
        },
      ],
    );
    triggerCsvDownload('template-import-karyawan.csv', csv);
  };

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setToastMsg(null);
    setHeaderError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 1_048_576) {
      setHeaderError('Ukuran file CSV maksimal 1 MB.');
      setPreviewRows([]);
      return;
    }

    const text = await file.text();
    const activeDepts = new Set(
      departments.filter((d) => d.is_active).map((d) => d.code.toUpperCase()),
    );
    const existingCodes = new Set(employees.map((emp) => emp.employee_code.toUpperCase()));

    const res = previewEmployeeImportCsv(text, activeDepts, existingCodes);
    setHeaderError(res.headerError);
    setPreviewRows(res.rows);
  };

  const validRows = previewRows.filter((r) => r.valid);
  const rejectedRows = previewRows.filter((r) => !r.valid);

  const handleCommitImport = async () => {
    if (validRows.length === 0) return;
    setErrorMsg(null);
    setToastMsg(null);
    setImporting(true);
    try {
      const res = await importEmployeeRows(
        validRows.map((r) => ({
          employee_code: r.employee_code,
          full_name: r.full_name,
          department_code: r.department_code,
          position: r.position,
          hire_date: r.hire_date,
          employment_type: r.employment_type,
        })),
      );
      setToastMsg(
        `Impor selesai: ${res.rows_written} baris berhasil disimpan, ${res.rows_rejected} baris ditolak server.`,
      );
      setPreviewRows([]);
      await loadMetaAndRuns();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melakukan impor CSV.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadRejects = () => {
    const csv = buildSafeCsv(
      ['row', 'employee_code', 'reason'],
      rejectedRows.map((r) => ({
        row: r.rowNumber,
        employee_code: r.employee_code,
        reason: r.reason ?? 'Invalid',
      })),
    );
    triggerCsvDownload('import-rejected-rows.csv', csv);
  };

  const executeEtl = async (mode: 'incremental' | 'full') => {
    setErrorMsg(null);
    setToastMsg(null);
    setRunningEtl(true);
    setShowFullRefreshConfirm(false);
    try {
      const res = await refreshAttendanceFactsV2({
        startDate: mode === 'full' ? etlStart : null,
        endDate: mode === 'full' ? etlEnd : null,
        mode,
      });
      setToastMsg(
        `ETL (${res.execution_mode}) selesai: ${res.rows_written} baris fakta ditulis (${res.range_start} s.d. ${res.range_end}) dalam ${res.duration_ms} ms.`,
      );
      await loadMetaAndRuns();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan ETL.');
    } finally {
      setRunningEtl(false);
    }
  };

  const handleEtlFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (etlMode === 'full') {
      setShowFullRefreshConfirm(true);
      return;
    }
    void executeEtl('incremental');
  };

  const handleRetryFailedJob = async (run: EtlRun) => {
    setErrorMsg(null);
    setToastMsg(null);
    setRetryingRunId(run.id);
    try {
      const res = await refreshAttendanceFactsV2({
        mode: 'retry',
        retryOfRunId: run.id,
      });
      setToastMsg(
        `Retry job selesai: ${res.rows_written} baris fakta ditulis dalam ${res.duration_ms} ms.`,
      );
      setSelectedFailedRun(null);
      await loadMetaAndRuns();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengulang job ETL.');
    } finally {
      setRetryingRunId(null);
    }
  };

  // Scope D: Complete 11-Report Catalog strictly gated by backend RBAC permissions
  const reportCatalog: ReportDefinition[] = React.useMemo(
    () => [
      {
        type: 'employees',
        category: 'employee',
        allowed: canReportEmployees,
        title: 'Data Master Karyawan',
        desc: 'Direktori karyawan, departemen, jabatan, job grade, cabang, dan status aktif.',
        fileBase: 'laporan-master-karyawan',
        columns: [
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'position', label: 'Jabatan' },
          { key: 'job_grade', label: 'Grade' },
          { key: 'branch_name', label: 'Cabang' },
          { key: 'hire_date', label: 'Tgl Masuk' },
          { key: 'employment_type', label: 'Tipe' },
          { key: 'status', label: 'Status' },
        ],
      },
      {
        type: 'employee_movement',
        category: 'employee',
        allowed: canReportEmployees && canReportOrg,
        title: 'Pergerakan & Penugasan Karyawan',
        desc: 'Riwayat penugasan primary/secondary/acting lintas departemen dan cabang.',
        fileBase: `laporan-mutasi-karyawan-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'assignment_type', label: 'Tipe' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'branch_name', label: 'Cabang' },
          { key: 'position_title', label: 'Jabatan' },
          { key: 'allocation_pct', label: 'Alokasi %', align: 'right' },
          { key: 'effective_from', label: 'Efektif' },
          { key: 'effective_to', label: 'Berakhir' },
        ],
      },
      {
        type: 'attendance_daily',
        category: 'attendance',
        allowed: canReportAttendance,
        title: `Absensi Harian (${activeTimezone})`,
        desc: `Log kehadiran harian, jam masuk/pulang (${activeTimezone}), keterlambatan, dan durasi kerja (tanpa GPS mentah).`,
        fileBase: `laporan-absensi-harian-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'work_date', label: 'Tanggal' },
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'status', label: 'Status' },
          { key: 'check_in_wita', label: 'Masuk' },
          { key: 'check_out_wita', label: 'Pulang' },
          { key: 'late_minutes', label: 'Telat (m)', align: 'right' },
          { key: 'worked_minutes', label: 'Kerja (m)', align: 'right' },
        ],
      },
      {
        type: 'attendance_summary',
        category: 'attendance',
        allowed: canReportAttendance,
        title: 'Ringkasan Absensi (ETL Facts)',
        desc: 'Rekap hari hadir, terlambat, menit telat, izin, alpa, dan incomplete.',
        fileBase: `laporan-absensi-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'present_days', label: 'Hadir', align: 'right' },
          { key: 'late_days', label: 'Telat', align: 'right' },
          { key: 'total_late_minutes', label: 'Menit Telat', align: 'right' },
          { key: 'leave_days', label: 'Izin', align: 'right' },
          { key: 'absent_days', label: 'Alpa', align: 'right' },
          { key: 'incomplete_days', label: 'Incomplete', align: 'right' },
        ],
      },
      {
        type: 'leave_summary',
        category: 'leave',
        allowed: canReportLeave,
        title: 'Ringkasan Pengajuan Izin',
        desc: 'Riwayat pengajuan cuti/izin, hari kerja, tahap approval, dan status (tanpa alasan medis sensitif).',
        fileBase: `laporan-izin-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'leave_type', label: 'Jenis' },
          { key: 'start_date', label: 'Mulai' },
          { key: 'end_date', label: 'Selesai' },
          { key: 'working_days', label: 'Hari Kerja', align: 'right' },
          { key: 'approval_stage', label: 'Tahap' },
          { key: 'status', label: 'Status' },
        ],
      },
      {
        type: 'leave_balance',
        category: 'leave',
        allowed: canReportLeave,
        title: 'Saldo & Utilisasi Cuti (Ledger)',
        desc: 'Hak cuti, pemakaian disetujui, dan sisa saldo aktif per karyawan dan jenis cuti.',
        fileBase: 'laporan-saldo-cuti',
        columns: [
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'leave_type_name', label: 'Jenis Cuti' },
          { key: 'granted_days', label: 'Hak', align: 'right' },
          { key: 'used_days', label: 'Terpakai', align: 'right' },
          { key: 'remaining_days', label: 'Sisa', align: 'right' },
        ],
      },
      {
        type: 'overtime_summary',
        category: 'overtime',
        allowed: canReportOvertime,
        title: 'Laporan Lembur & Persetujuan',
        desc: 'Riwayat pengajuan lembur, jam disetujui, biaya simulasi, dan status persetujuan.',
        fileBase: `laporan-lembur-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'work_date', label: 'Tanggal' },
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'approved_hours', label: 'Jam', align: 'right' },
          { key: 'currency', label: 'Mata Uang' },
          { key: 'calculated_amount', label: 'Biaya', isCurrency: true, align: 'right' },
          { key: 'status', label: 'Status' },
        ],
      },
      {
        type: 'payroll_final',
        category: 'payroll',
        allowed: canReportPayroll,
        title: 'Laporan Payroll Final (Simulasi)',
        desc: 'Snapshot komponen gaji, hari hadir, gross, net, dan status bayar (khusus periode final).',
        fileBase: `laporan-payroll-final-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'period', label: 'Periode' },
          { key: 'currency', label: 'Mata Uang' },
          { key: 'employee_code', label: 'Kode' },
          { key: 'full_name', label: 'Nama' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'present_days', label: 'Hadir', align: 'right' },
          { key: 'gross', label: 'Gross', isCurrency: true, align: 'right' },
          { key: 'deduction', label: 'Potongan', isCurrency: true, align: 'right' },
          { key: 'net', label: 'Net', isCurrency: true, align: 'right' },
          { key: 'payment_status', label: 'Status Bayar' },
        ],
      },
      {
        type: 'payroll_by_department',
        category: 'payroll',
        allowed: canReportPayroll,
        title: 'Payroll Final per Departemen',
        desc: 'Agregasi total gaji pokok, tunjangan, potongan, gross, dan net per departemen.',
        fileBase: `laporan-payroll-departemen-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'period', label: 'Periode' },
          { key: 'currency', label: 'Mata Uang' },
          { key: 'department_name', label: 'Departemen' },
          { key: 'employee_count', label: 'Karyawan', align: 'right' },
          { key: 'total_allowances', label: 'Tunjangan', isCurrency: true, align: 'right' },
          { key: 'total_deductions', label: 'Potongan', isCurrency: true, align: 'right' },
          { key: 'total_gross', label: 'Gross', isCurrency: true, align: 'right' },
          { key: 'total_net', label: 'Net', isCurrency: true, align: 'right' },
          { key: 'paid_count', label: 'Dibayar', align: 'right' },
        ],
      },
      {
        type: 'executive_summary',
        category: 'management',
        allowed: canReportManagement && (canReportEmployees || canReportAttendance),
        title: 'Ringkasan Eksekutif SDM Bulanan',
        desc: 'Konsolidasi headcount, kehadiran, keterlambatan, lembur, dan payroll final per departemen.',
        fileBase: `ringkasan-eksekutif-sdm-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'department_name', label: 'Departemen' },
          { key: 'active_employees', label: 'Aktif', align: 'right' },
          { key: 'present_days', label: 'Hadir', align: 'right' },
          { key: 'absent_days', label: 'Alpa', align: 'right' },
          { key: 'late_days', label: 'Telat', align: 'right' },
          { key: 'approved_overtime_hours', label: 'Lembur (Jam)', align: 'right' },
          { key: 'finalized_payroll_net', label: 'Payroll Net', isCurrency: true, align: 'right' },
        ],
      },
      {
        type: 'group_performance',
        category: 'management',
        allowed: canReportManagement && (canReportEmployees || canReportAttendance),
        title: 'Laporan Kinerja Grup Perusahaan',
        desc: 'Perbandingan performa lintas entitas terotorisasi dengan pemisahan mata uang ISO.',
        fileBase: `laporan-kinerja-grup-${repStart}-sd-${repEnd}`,
        columns: [
          { key: 'company_code', label: 'Kode' },
          { key: 'company_name', label: 'Perusahaan' },
          { key: 'currency', label: 'Mata Uang' },
          { key: 'active_employees', label: 'Aktif', align: 'right' },
          { key: 'present_days', label: 'Hadir', align: 'right' },
          { key: 'approved_leave_days', label: 'Cuti (Hr)', align: 'right' },
          { key: 'approved_overtime_hours', label: 'Lembur (Jam)', align: 'right' },
          { key: 'finalized_payroll_net', label: 'Payroll Final', isCurrency: true, align: 'right' },
        ],
      },
    ],
    [
      activeTimezone,
      canReportAttendance,
      canReportEmployees,
      canReportLeave,
      canReportManagement,
      canReportOrg,
      canReportOvertime,
      canReportPayroll,
      repEnd,
      repStart,
    ],
  );

  const visibleReports = reportCatalog.filter(
    (r) => r.allowed && (repCategory === 'all' || r.category === repCategory),
  );

  const handleRunReport = async (
    def: ReportDefinition,
    action: 'preview' | 'csv' | 'xlsx' | 'pdf',
  ) => {
    setErrorMsg(null);
    setToastMsg(null);
    const key = `${def.type}:${action}`;
    setExportingKey(key);
    try {
      const rows = await getHrReport(def.type, repStart || null, repEnd || null, repDeptId || null);
      if (rows.length === 0) {
        setErrorMsg(`Tidak ada data untuk "${def.title}" pada rentang/filter yang dipilih.`);
        return;
      }

      if (action === 'preview') {
        setPreviewReport({ def, rows, page: 1 });
      } else if (action === 'csv') {
        const csv = buildSafeCsv(
          def.columns.map((c) => c.key),
          rows,
        );
        triggerCsvDownload(`${def.fileBase}.csv`, csv);
        setToastMsg(`Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (CSV).`);
      } else if (action === 'xlsx') {
        const bytes = buildSafeXlsxBytes(
          def.title,
          def.columns.map((c) => ({ key: c.key, label: c.label })),
          rows,
          [
            `PeopleInsight — ${def.title} (${activeCompany?.display_name ?? 'Perusahaan Aktif'})`,
            `Rentang: ${repStart || 'Semua'} s.d. ${repEnd || 'Semua'} · Mata uang: ${activeCurrency} · Data sintetis (non-filing)`,
          ],
        );
        triggerXlsxDownload(`${def.fileBase}.xlsx`, bytes);
        setToastMsg(`Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (Excel .xlsx).`);
      } else {
        triggerReportPdfDownload(`${def.fileBase}.pdf`, {
          title: def.title,
          subtitle: `Rentang ${repStart || 'Semua'} s.d. ${repEnd || 'Semua'}`,
          companyLabel: `${activeCompany?.display_name ?? 'PeopleInsight'} (${activeCurrency})`,
          currency: activeCurrency,
          columns: def.columns,
          rows,
        });
        setToastMsg(`Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (PDF).`);
      }

      await logReportExport({
        reportType: def.type,
        exportFormat: action,
        filters: {
          start_date: repStart || null,
          end_date: repEnd || null,
          department_id: repDeptId || null,
        },
        rowCount: rows.length,
      }).catch(() => {});
      await loadMetaAndRuns();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses laporan.');
    } finally {
      setExportingKey(null);
    }
  };

  // ETL KPI derivations
  const lastSuccessRun = etlRuns.find((r) => r.status === 'success' && r.run_type === 'attendance_facts');
  const failedRunsCount = etlRuns.filter((r) => r.status === 'failed').length;
  const avgDurationMs = React.useMemo(() => {
    const withDur = etlRuns.filter((r) => typeof r.duration_ms === 'number' && r.status === 'success');
    if (withDur.length === 0) return 0;
    return Math.round(withDur.reduce((s, r) => s + (r.duration_ms ?? 0), 0) / withDur.length);
  }, [etlRuns]);

  const previewTotalPages = previewReport
    ? Math.max(1, Math.ceil(previewReport.rows.length / PREVIEW_PAGE_SIZE))
    : 1;
  const previewSlice = previewReport
    ? previewReport.rows.slice(
        (previewReport.page - 1) * PREVIEW_PAGE_SIZE,
        previewReport.page * PREVIEW_PAGE_SIZE,
      )
    : [];

  return (
    <AppShell role="admin" pageTitle="Manajemen Data">
      <div className="space-y-5">
        <PageHeader
          title="Manajemen data"
          description="Pipeline impor CSV master karyawan, monitoring ETL fakta harian, dan pusat ekspor laporan (CSV, Excel .xlsx, PDF)."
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

        <div className="border-b border-border flex flex-wrap gap-6" role="tablist">
          {canImport ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'import'}
              onClick={() => setTab('import')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'import'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Import CSV
            </button>
          ) : null}
          {canRunEtl ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'etl'}
              onClick={() => setTab('etl')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'etl'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Pipeline ETL ({etlRuns.length})
            </button>
          ) : null}
          {canExportReports ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'reports'}
              onClick={() => setTab('reports')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                tab === 'reports'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Laporan CSV / XLSX / PDF
            </button>
          ) : null}
        </div>

        {tab === 'import' ? (
          <div className="space-y-4">
            <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Pipeline A — Import CSV master karyawan
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Header wajib: <code>{IMPORT_REQUIRED_HEADERS.join(', ')}</code> · Maks 1 MB /
                    1000 baris · Tidak membuat akun login.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Unduh template
                </Button>
              </div>

              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Pilih file CSV master karyawan"
                onChange={(e) => void handleCsvFile(e)}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
              />

              {headerError ? (
                <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">
                  {headerError}
                </div>
              ) : null}

              {previewRows.length > 0 ? (
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">
                      Pratinjau: {previewRows.length} total ·{' '}
                      <span className="text-[var(--success-text)]">{validRows.length} valid</span> ·{' '}
                      <span className="text-[var(--danger-text)]">{rejectedRows.length} ditolak</span>
                    </p>
                    <div className="flex gap-2">
                      {rejectedRows.length > 0 ? (
                        <Button variant="outline" size="sm" onClick={handleDownloadRejects}>
                          Unduh baris ditolak
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        disabled={validRows.length === 0 || importing}
                        onClick={() => void handleCommitImport()}
                      >
                        <Upload className="h-4 w-4" aria-hidden="true" />
                        {importing ? 'Mengimpor…' : `Impor ${validRows.length} baris valid`}
                      </Button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                          <th className="p-2.5">Baris</th>
                          <th className="p-2.5">Kode</th>
                          <th className="p-2.5">Nama</th>
                          <th className="p-2.5">Dept</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {previewRows.slice(0, 20).map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="p-2.5 tabular-nums">{r.rowNumber}</td>
                            <td className="p-2.5 font-medium">{r.employee_code || '—'}</td>
                            <td className="p-2.5">{r.full_name || '—'}</td>
                            <td className="p-2.5">{r.department_code || '—'}</td>
                            <td className="p-2.5">
                              <StatusChip
                                label={r.valid ? 'Valid' : 'Ditolak'}
                                tone={r.valid ? 'success' : 'danger'}
                              />
                            </td>
                            <td className="p-2.5 text-muted-foreground">{r.reason ?? 'Siap diimpor'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        ) : tab === 'etl' ? (
          <div className="space-y-5">
            {/* Scope E: ETL Monitoring Summary KPIs */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Sinkronisasi sukses terakhir"
                value={lastSuccessRun ? formatDateID(lastSuccessRun.started_at) : 'Belum ada'}
                helper={
                  lastSuccessRun
                    ? `${formatTimeInTimezone(lastSuccessRun.started_at, activeTimezone)} · ${lastSuccessRun.rows_written} baris`
                    : 'Jalankan ETL untuk sinkronisasi awal'
                }
              />
              <MetricCard
                label="Total riwayat job"
                value={String(etlRuns.length)}
                helper="30 eksekusi terbaru (perusahaan aktif)"
              />
              <MetricCard
                label="Job gagal"
                value={String(failedRunsCount)}
                helper={failedRunsCount > 0 ? 'Tersedia aksi Retry pada tabel' : 'Nol kegagalan tercatat'}
              />
              <MetricCard
                label="Rata-rata durasi"
                value={`${avgDurationMs} ms`}
                helper="Eksekusi sukses PostgreSQL"
              />
            </section>

            <form
              onSubmit={handleEtlFormSubmit}
              className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-5"
            >
              <div className="space-y-1">
                <label htmlFor="etl-mode" className="block text-xs font-medium text-foreground">
                  Mode eksekusi
                </label>
                <select
                  id="etl-mode"
                  value={etlMode}
                  onChange={(e) => setEtlMode(e.target.value as 'incremental' | 'full')}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="incremental">Incremental Refresh (otomatis)</option>
                  <option value="full">Full Refresh (rentang tanggal)</option>
                </select>
              </div>
              {etlMode === 'full' ? (
                <>
                  <div className="space-y-1">
                    <label htmlFor="etl-start" className="block text-xs font-medium text-foreground">
                      Mulai tanggal
                    </label>
                    <Input
                      id="etl-start"
                      type="date"
                      value={etlStart}
                      onChange={(e) => setEtlStart(e.target.value)}
                      className="w-40"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="etl-end" className="block text-xs font-medium text-foreground">
                      Sampai tanggal (maks 366 hari)
                    </label>
                    <Input
                      id="etl-end"
                      type="date"
                      max={todayWita}
                      value={etlEnd}
                      onChange={(e) => setEtlEnd(e.target.value)}
                      className="w-40"
                    />
                  </div>
                </>
              ) : null}
              <Button type="submit" disabled={runningEtl}>
                <Play className="h-4 w-4" aria-hidden="true" />
                {runningEtl
                  ? 'Menjalankan ETL…'
                  : etlMode === 'incremental'
                    ? 'Jalankan Incremental ETL'
                    : 'Jalankan Full Refresh'}
              </Button>
            </form>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">Riwayat & Monitoring Job ETL</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Tipe & Mode</th>
                      <th className="h-11 px-4">Waktu ({activeTimezone})</th>
                      <th className="h-11 px-4">Rentang</th>
                      <th className="h-11 px-4 text-right">Durasi</th>
                      <th className="h-11 px-4">Status</th>
                      <th className="h-11 px-4 text-right">Read / Write / Reject</th>
                      <th className="h-11 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {etlRuns.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          Belum ada riwayat eksekusi ETL.
                        </td>
                      </tr>
                    ) : (
                      etlRuns.map((run) => (
                        <tr key={run.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-foreground">{run.run_type}</p>
                            <p className="text-[11px] text-muted-foreground capitalize">
                              mode: {run.execution_mode ?? 'full'}
                              {run.retry_of_run_id ? ` · retry` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                            {formatDateID(run.started_at)} ·{' '}
                            {formatTimeInTimezone(run.started_at, activeTimezone)}
                          </td>
                          <td className="px-4 py-3 text-xs tabular-nums">
                            {run.range_start ? `${run.range_start} – ${run.range_end}` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right text-xs tabular-nums">
                            {typeof run.duration_ms === 'number' ? `${run.duration_ms} ms` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip
                              label={
                                run.status === 'success'
                                  ? 'Sukses'
                                  : run.status === 'failed'
                                    ? 'Gagal'
                                    : 'Berjalan'
                              }
                              tone={
                                run.status === 'success'
                                  ? 'success'
                                  : run.status === 'failed'
                                    ? 'danger'
                                    : 'warning'
                              }
                            />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-xs">
                            {run.rows_read} / {run.rows_written} / {run.rows_rejected}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {run.status === 'failed' ? (
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSelectedFailedRun(run)}
                                >
                                  Detail
                                </Button>
                                {run.run_type === 'attendance_facts' ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={retryingRunId === run.id}
                                    onClick={() => void handleRetryFailedJob(run)}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    {retryingRunId === run.id ? 'Mengulang…' : 'Retry'}
                                  </Button>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Scope D Filter Bar */}
            <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
              <div className="space-y-1">
                <label htmlFor="rep-start" className="block text-xs font-medium text-foreground">
                  Dari tanggal
                </label>
                <Input
                  id="rep-start"
                  type="date"
                  value={repStart}
                  onChange={(e) => setRepStart(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rep-end" className="block text-xs font-medium text-foreground">
                  Sampai tanggal
                </label>
                <Input
                  id="rep-end"
                  type="date"
                  value={repEnd}
                  onChange={(e) => setRepEnd(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rep-dept" className="block text-xs font-medium text-foreground">
                  Departemen
                </label>
                <select
                  id="rep-dept"
                  value={repDeptId}
                  onChange={(e) => setRepDeptId(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">Semua departemen</option>
                  {departments
                    .filter((d) => d.is_active)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="rep-cat" className="block text-xs font-medium text-foreground">
                  Kategori laporan
                </label>
                <select
                  id="rep-cat"
                  value={repCategory}
                  onChange={(e) => setRepCategory(e.target.value as ReportCategory)}
                  className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="all">Semua kategori ({reportCatalog.filter((r) => r.allowed).length})</option>
                  <option value="employee">Karyawan</option>
                  <option value="attendance">Absensi</option>
                  <option value="leave">Cuti &amp; Izin</option>
                  <option value="overtime">Lembur</option>
                  <option value="payroll">Payroll Final</option>
                  <option value="management">Manajemen &amp; Grup</option>
                </select>
              </div>
              <p className="w-full text-xs text-muted-foreground">
                Semua ekspor bebas NIK, telepon, alamat, koordinat GPS mentah, dinetralkan dari
                formula injection, dan dicatat ke audit trail ekspor.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visibleReports.map((rep) => (
                <div
                  key={rep.type}
                  className="rounded-[10px] border border-border bg-card p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{rep.title}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{rep.desc}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={exportingKey === `${rep.type}:preview`}
                      onClick={() => void handleRunReport(rep, 'preview')}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Pratinjau
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={exportingKey === `${rep.type}:csv`}
                      onClick={() => void handleRunReport(rep, 'csv')}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      CSV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={exportingKey === `${rep.type}:xlsx`}
                      onClick={() => void handleRunReport(rep, 'xlsx')}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                      Excel
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={exportingKey === `${rep.type}:pdf`}
                      onClick={() => void handleRunReport(rep, 'pdf')}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      PDF
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Paginated Report Preview Panel */}
            {previewReport ? (
              <section
                aria-label="Pratinjau laporan"
                className="rounded-[10px] border border-border bg-card overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Pratinjau: {previewReport.def.title} ({previewReport.rows.length} baris)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Halaman {previewReport.page} / {previewTotalPages}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {previewTotalPages > 1 ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewReport.page <= 1}
                          onClick={() =>
                            setPreviewReport((prev) =>
                              prev ? { ...prev, page: Math.max(1, prev.page - 1) } : null,
                            )
                          }
                        >
                          Sebelumnya
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewReport.page >= previewTotalPages}
                          onClick={() =>
                            setPreviewReport((prev) =>
                              prev ? { ...prev, page: Math.min(previewTotalPages, prev.page + 1) } : null,
                            )
                          }
                        >
                          Berikutnya
                        </Button>
                      </>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewReport(null)}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Tutup
                    </Button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                        {previewReport.def.columns.map((c) => (
                          <th key={c.key} className="p-2.5">
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {previewSlice.map((row, idx) => (
                        <tr key={idx}>
                          {previewReport.def.columns.map((c) => (
                            <td key={c.key} className="p-2.5 tabular-nums">
                              {row[c.key] === null || row[c.key] === undefined
                                ? '—'
                                : String(row[c.key])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            {/* Scope E: Append-Only Report Generation & Export History Audit Trail */}
            <section className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">
                  Riwayat Generasi &amp; Ekspor Laporan (Audit Trail)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                      <th className="p-3">Waktu ({activeTimezone})</th>
                      <th className="p-3">Laporan</th>
                      <th className="p-3">Format</th>
                      <th className="p-3 text-right">Jumlah Baris</th>
                      <th className="p-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {exportLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-muted-foreground">
                          Belum ada riwayat ekspor laporan pada perusahaan aktif.
                        </td>
                      </tr>
                    ) : (
                      exportLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="p-3 text-muted-foreground tabular-nums">
                            {formatDateID(log.created_at)} ·{' '}
                            {formatTimeInTimezone(log.created_at, activeTimezone)}
                          </td>
                          <td className="p-3 font-medium text-foreground">{log.report_type}</td>
                          <td className="p-3 uppercase font-mono">{log.export_format}</td>
                          <td className="p-3 text-right tabular-nums">{log.row_count}</td>
                          <td className="p-3">
                            <StatusChip
                              label={log.status === 'success' ? 'Sukses' : 'Gagal'}
                              tone={log.status === 'success' ? 'success' : 'danger'}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* Confirmation Dialog for High-Impact Full Refresh ETL (Scope E) */}
        {showFullRefreshConfirm ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi Full Refresh ETL"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Konfirmasi Full Refresh ETL
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Operasi ini akan membangun ulang seluruh fakta absensi harian pada rentang{' '}
                    <strong>{etlStart}</strong> s.d. <strong>{etlEnd}</strong> untuk perusahaan
                    aktif secara atomik dan idempoten. Lanjutkan?
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowFullRefreshConfirm(false)}
                >
                  Batal
                </Button>
                <Button type="button" onClick={() => void executeEtl('full')}>
                  Ya, Jalankan Full Refresh
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Failed Job Error Details Modal (Scope E) */}
        {selectedFailedRun ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Detail kegagalan job ETL"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          >
            <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h2 className="text-base font-semibold text-foreground">
                  Detail Kegagalan ETL ({selectedFailedRun.run_type})
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedFailedRun(null)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup detail error"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2 text-xs">
                <p>
                  <span className="text-muted-foreground">Waktu:</span>{' '}
                  <strong>
                    {formatDateID(selectedFailedRun.started_at)} ·{' '}
                    {formatTimeInTimezone(selectedFailedRun.started_at, activeTimezone)} (
                    {activeTimezone})
                  </strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Rentang:</span>{' '}
                  {selectedFailedRun.range_start ?? '—'} s.d. {selectedFailedRun.range_end ?? '—'}
                </p>
                <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-[var(--danger-text)]">
                  {selectedFailedRun.error_summary ?? 'Tidak ada ringkasan error.'}
                </div>
                {selectedFailedRun.error_details ? (
                  <pre className="max-h-40 overflow-auto rounded-lg border border-border bg-secondary/40 p-2.5 text-[11px]">
                    {JSON.stringify(selectedFailedRun.error_details, null, 2)}
                  </pre>
                ) : null}
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedFailedRun(null)}
                >
                  Tutup
                </Button>
                {selectedFailedRun.run_type === 'attendance_facts' ? (
                  <Button
                    type="button"
                    disabled={retryingRunId === selectedFailedRun.id}
                    onClick={() => void handleRetryFailedJob(selectedFailedRun)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry Job Ini
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
