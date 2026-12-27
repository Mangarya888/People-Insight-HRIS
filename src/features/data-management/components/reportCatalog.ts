import type { HrReportType } from '@/features/analytics/analyticsService';
import type { PdfReportColumn } from '@/lib/reportPdf';

export type ReportCategory =
  | 'all'
  | 'employee'
  | 'attendance'
  | 'leave'
  | 'overtime'
  | 'payroll'
  | 'management';

export interface ReportDefinition {
  type: HrReportType;
  category: Exclude<ReportCategory, 'all'>;
  allowed: boolean;
  title: string;
  desc: string;
  columns: PdfReportColumn[];
  fileBase: string;
}

export interface BuildReportCatalogParams {
  activeTimezone: string;
  repStart: string;
  repEnd: string;
  canReportEmployees: boolean;
  canReportOrg: boolean;
  canReportAttendance: boolean;
  canReportLeave: boolean;
  canReportOvertime: boolean;
  canReportPayroll: boolean;
  canReportManagement: boolean;
}

export function buildReportCatalog({
  activeTimezone,
  repStart,
  repEnd,
  canReportEmployees,
  canReportOrg,
  canReportAttendance,
  canReportLeave,
  canReportOvertime,
  canReportPayroll,
  canReportManagement,
}: BuildReportCatalogParams): ReportDefinition[] {
  return [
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
      type: 'contract_expiry',
      category: 'employee',
      allowed: canReportEmployees,
      title: 'Jadwal Berakhir Kontrak & Probation',
      desc: 'Daftar karyawan aktif dengan kontrak atau probation berakhir dalam rentang tanggal laporan (default 60 hari ke depan).',
      fileBase: `laporan-berakhir-kontrak-${repStart}-sd-${repEnd}`,
      columns: [
        { key: 'employee_code', label: 'Kode' },
        { key: 'full_name', label: 'Nama' },
        { key: 'department_name', label: 'Departemen' },
        { key: 'contract_type_label', label: 'Jenis Kontrak' },
        { key: 'contract_number', label: 'No. Kontrak' },
        { key: 'end_date', label: 'Tgl Berakhir' },
        { key: 'days_remaining', label: 'Sisa Hari', align: 'right' },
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
        { key: 'check_in_local', label: `Masuk (${activeTimezone})` },
        { key: 'check_out_local', label: `Pulang (${activeTimezone})` },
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
      type: 'daily_attendance_exceptions',
      category: 'attendance',
      allowed: canReportAttendance,
      title: 'Exception Kehadiran Harian — Belum Hadir & Terlambat',
      desc: 'Daftar karyawan aktif yang belum hadir (tanpa cuti disetujui) atau terlambat pada rentang tanggal terpilih, tanpa koordinat GPS mentah.',
      fileBase: `laporan-exception-kehadiran-${repStart}-sd-${repEnd}`,
      columns: [
        { key: 'work_date', label: 'Tanggal' },
        { key: 'employee_code', label: 'Kode' },
        { key: 'full_name', label: 'Nama' },
        { key: 'department_name', label: 'Departemen' },
        { key: 'exception_type', label: 'Kategori Exception' },
        { key: 'check_in_local', label: `Masuk (${activeTimezone})` },
        { key: 'late_minutes', label: 'Telat (m)', align: 'right' },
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
  ];
}

export function normalizeReportRows(
  reportType: HrReportType,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  if (reportType !== 'attendance_daily') {
    return rows;
  }
  return rows.map((row) => {
    const { check_in_wita, check_out_wita, ...rest } = row;
    return {
      ...rest,
      check_in_local: row.check_in_local ?? check_in_wita ?? null,
      check_out_local: row.check_out_local ?? check_out_wita ?? null,
    };
  });
}
