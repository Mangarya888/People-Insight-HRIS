import * as React from 'react';
import { Download, Upload } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { importEmployeeRows } from '@/features/analytics/analyticsService';
import {
  buildSafeCsv,
  IMPORT_REQUIRED_HEADERS,
  type ParsedCsvImportRow,
  previewEmployeeImportCsv,
  triggerCsvDownload,
} from '@/lib/csv';
import type { Department, Employee } from '@/types/domain';

interface EmployeeCsvImportTabProps {
  departments: Department[];
  employees: Employee[];
  onImported: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function EmployeeCsvImportTab({
  departments,
  employees,
  onImported,
  onError,
  onToast,
}: EmployeeCsvImportTabProps) {
  const [previewRows, setPreviewRows] = React.useState<ParsedCsvImportRow[]>([]);
  const [headerError, setHeaderError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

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
    onError(null);
    onToast(null);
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
    onError(null);
    onToast(null);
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
      onToast(
        `Impor selesai: ${res.rows_written} baris berhasil disimpan, ${res.rows_rejected} baris ditolak server.`,
      );
      setPreviewRows([]);
      await onImported();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal melakukan impor CSV.');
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

  return (
    <div className="space-y-4">
      <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Pipeline A — Import CSV master karyawan
            </h2>
            <p className="text-xs text-muted-foreground">
              Header wajib: <code>{IMPORT_REQUIRED_HEADERS.join(', ')}</code> · Maks 1 MB / 1000
              baris · Tidak membuat akun login.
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
                      <td className="p-2.5 text-muted-foreground">
                        {r.reason ?? 'Siap diimpor'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
