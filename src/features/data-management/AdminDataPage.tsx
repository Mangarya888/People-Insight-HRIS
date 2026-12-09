import * as React from 'react';
import { Download, Play, Upload } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type EtlRun,
  getHrReport,
  importEmployeeRows,
  listEtlRuns,
  refreshAttendanceFacts,
} from '@/features/analytics/analyticsService';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';
import {
  buildSafeCsv,
  IMPORT_REQUIRED_HEADERS,
  type ParsedCsvImportRow,
  previewEmployeeImportCsv,
  triggerCsvDownload,
} from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { formatTimeWita, getTodayWitaISO } from '@/lib/geo';
import type { Department, Employee } from '@/types/domain';

export function AdminDataPage() {
  const todayWita = getTodayWitaISO();
  const [tab, setTab] = React.useState<'import' | 'etl' | 'reports'>('import');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  // Import CSV state
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [previewRows, setPreviewRows] = React.useState<ParsedCsvImportRow[]>([]);
  const [headerError, setHeaderError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

  // ETL state
  const [etlStart, setEtlStart] = React.useState('2026-11-01');
  const [etlEnd, setEtlEnd] = React.useState(todayWita);
  const [runningEtl, setRunningEtl] = React.useState(false);
  const [etlRuns, setEtlRuns] = React.useState<EtlRun[]>([]);

  // Reports state
  const [repStart, setRepStart] = React.useState('2026-11-01');
  const [repEnd, setRepEnd] = React.useState(todayWita);
  const [exportingType, setExportingType] = React.useState<string | null>(null);

  const loadMetaAndRuns = React.useCallback(async () => {
    try {
      const [depts, emps, runs] = await Promise.all([
        listDepartments(),
        listEmployees(),
        listEtlRuns(),
      ]);
      setDepartments(depts);
      setEmployees(emps);
      setEtlRuns(runs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat metadata manajemen data.');
    }
  }, []);

  React.useEffect(() => {
    void loadMetaAndRuns();
  }, [loadMetaAndRuns]);

  const handleDownloadTemplate = () => {
    const csv = buildSafeCsv([...IMPORT_REQUIRED_HEADERS], [
      {
        employee_code: 'PI-101',
        full_name: 'Contoh Karyawan',
        department_code: 'ENG',
        position: 'Software Engineer',
        hire_date: '2026-02-02',
        employment_type: 'permanent',
      },
    ]);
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
    const activeDepts = new Set(departments.filter((d) => d.is_active).map((d) => d.code.toUpperCase()));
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

  const handleRunEtl = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);
    setRunningEtl(true);
    try {
      const res = await refreshAttendanceFacts(etlStart, etlEnd);
      setToastMsg(`ETL selesai (${res.rows_written} baris fakta ditulis).`);
      await loadMetaAndRuns();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan ETL.');
    } finally {
      setRunningEtl(false);
    }
  };

  const handleDownloadReport = async (
    reportType: 'employees' | 'attendance_summary' | 'leave_summary' | 'payroll_final',
    headers: string[],
    filename: string,
  ) => {
    setErrorMsg(null);
    setExportingType(reportType);
    try {
      const rows = await getHrReport(reportType, repStart, repEnd, null);
      if (rows.length === 0) {
        setErrorMsg(`Tidak ada data untuk laporan ${filename} pada rentang yang dipilih.`);
        return;
      }
      const csv = buildSafeCsv(headers, rows);
      triggerCsvDownload(filename, csv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExportingType(null);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Manajemen Data">
      <div className="space-y-5">
        <PageHeader
          title="Manajemen data"
          description="Pipeline impor CSV master karyawan, eksekusi ETL fakta harian, dan ekspor laporan aman."
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {toastMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[#BBF7D0] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {toastMsg}
          </div>
        ) : null}

        <div className="border-b border-border flex gap-6" role="tablist">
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
            Laporan CSV
          </button>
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
                <div className="rounded-lg border border-[#FECACA] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">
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
            <form
              onSubmit={handleRunEtl}
              className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-5"
            >
              <div className="space-y-1">
                <label htmlFor="etl-start" className="text-xs font-medium text-foreground">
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
                <label htmlFor="etl-end" className="text-xs font-medium text-foreground">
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
              <Button type="submit" disabled={runningEtl}>
                <Play className="h-4 w-4" aria-hidden="true" />
                {runningEtl ? 'Menjalankan ETL…' : 'Jalankan ETL'}
              </Button>
            </form>

            <div className="rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Tipe</th>
                      <th className="h-11 px-4">Waktu (WITA)</th>
                      <th className="h-11 px-4">Rentang</th>
                      <th className="h-11 px-4">Status</th>
                      <th className="h-11 px-4 text-right">Read / Write / Reject</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {etlRuns.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          Belum ada riwayat eksekusi ETL.
                        </td>
                      </tr>
                    ) : (
                      etlRuns.map((run) => (
                        <tr key={run.id}>
                          <td className="px-4 py-3 font-medium">{run.run_type}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                            {formatDateID(run.started_at)} · {formatTimeWita(run.started_at)}
                          </td>
                          <td className="px-4 py-3 text-xs tabular-nums">
                            {run.range_start ? `${run.range_start} – ${run.range_end}` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip
                              label={run.status === 'success' ? 'Sukses' : run.status === 'failed' ? 'Gagal' : 'Berjalan'}
                              tone={run.status === 'success' ? 'success' : run.status === 'failed' ? 'danger' : 'warning'}
                            />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-xs">
                            {run.rows_read} / {run.rows_written} / {run.rows_rejected}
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card p-4">
              <div className="space-y-1">
                <label htmlFor="rep-start" className="text-xs font-medium text-foreground">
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
                <label htmlFor="rep-end" className="text-xs font-medium text-foreground">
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
              <p className="text-xs text-muted-foreground">
                Semua ekspor CSV bebas NIK, telepon, alamat, koordinat GPS mentah, dan dinetralkan dari
                formula injection.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[
                {
                  type: 'employees' as const,
                  title: 'Data Master Karyawan',
                  desc: 'Kode, nama, departemen, jabatan, tanggal bergabung, status.',
                  headers: ['employee_code', 'full_name', 'department_code', 'department_name', 'position', 'hire_date', 'end_date', 'employment_type', 'status'],
                  file: 'laporan-master-karyawan.csv',
                },
                {
                  type: 'attendance_summary' as const,
                  title: 'Ringkasan Absensi (ETL Facts)',
                  desc: 'Rekap hari hadir, terlambat, menit telat, izin, alpa, dan incomplete.',
                  headers: ['employee_code', 'full_name', 'department_name', 'present_days', 'late_days', 'total_late_minutes', 'leave_days', 'absent_days', 'incomplete_days'],
                  file: `laporan-absensi-${repStart}-sd-${repEnd}.csv`,
                },
                {
                  type: 'leave_summary' as const,
                  title: 'Ringkasan Pengajuan Izin',
                  desc: 'Jenis, rentang tanggal, dan status persetujuan (tanpa alasan sensitif).',
                  headers: ['employee_code', 'full_name', 'department_name', 'leave_type', 'start_date', 'end_date', 'status'],
                  file: `laporan-izin-${repStart}-sd-${repEnd}.csv`,
                },
                {
                  type: 'payroll_final' as const,
                  title: 'Laporan Payroll Final (Simulasi)',
                  desc: 'Snapshot komponen gaji, hari hadir, gross, net, dan status bayar.',
                  headers: ['period', 'employee_code', 'full_name', 'department_name', 'present_days', 'base_salary', 'fixed_allowance', 'meal_total', 'overtime', 'bonus', 'deduction', 'gross', 'net', 'payment_status'],
                  file: 'laporan-payroll-final.csv',
                },
              ].map((rep) => (
                <div key={rep.type} className="rounded-[10px] border border-border bg-card p-5 flex flex-col justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{rep.title}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{rep.desc}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={exportingType === rep.type}
                    onClick={() => void handleDownloadReport(rep.type, rep.headers, rep.file)}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {exportingType === rep.type ? 'Menyiapkan…' : 'Unduh CSV'}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
