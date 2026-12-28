import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  type AttendanceImportMode,
  type AttendanceImportResult,
  importAttendancesBulk,
} from '@/features/attendance/attendanceService';
import {
  ATTENDANCE_IMPORT_MAX_ROWS,
  buildAttendanceTemplateCsv,
  buildAttendanceTemplateXlsx,
  type ParsedAttendanceImportRow,
  parseAttendanceImportFile,
} from '@/features/data-management/attendanceImportParser';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { getPaginationMeta } from '@/lib/pagination';
import { cn } from '@/lib/utils';
import { triggerXlsxDownload } from '@/lib/xlsx';
import type { Employee } from '@/types/domain';

interface AttendanceImportTabProps {
  activeCompanyId: string | null | undefined;
  activeTimezone: string;
  employees: Employee[];
  onImported: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

const PREVIEW_LIMIT = 50;

export function AttendanceImportTab({
  activeCompanyId,
  activeTimezone,
  employees,
  onImported,
  onError,
  onToast,
}: AttendanceImportTabProps) {
  const [selectedFile, setSelectedFile] = React.useState<{
    name: string;
    size: number;
  } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [headerError, setHeaderError] = React.useState<string | null>(null);
  const [previewRows, setPreviewRows] = React.useState<ParsedAttendanceImportRow[]>([]);
  const [duplicateMode, setDuplicateMode] = React.useState<AttendanceImportMode>('skip');
  const [importing, setImporting] = React.useState(false);
  const [importResult, setImportResult] = React.useState<AttendanceImportResult | null>(
    null,
  );
  const submittingRef = React.useRef(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Only perform client-side employee_code existence checks when full employee roster is loaded
  const knownEmployeeCodes = React.useMemo(() => {
    const meta = getPaginationMeta(employees);
    if (employees.length === 0 || meta.hasMore) return undefined;
    return new Set(employees.map((e) => e.employee_code.trim().toUpperCase()));
  }, [employees]);

  const handleDownloadCsvTemplate = () => {
    triggerCsvDownload('template-impor-absensi.csv', buildAttendanceTemplateCsv());
  };

  const handleDownloadXlsxTemplate = () => {
    triggerXlsxDownload('template-impor-absensi.xlsx', buildAttendanceTemplateXlsx());
  };

  const processFile = async (file: File | undefined) => {
    onError(null);
    onToast(null);
    setHeaderError(null);
    setImportResult(null);
    if (!file) return;

    setSelectedFile({ name: file.name, size: file.size });
    const parsed = await parseAttendanceImportFile(file, knownEmployeeCodes);
    setHeaderError(parsed.headerError);
    setPreviewRows(parsed.rows);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processFile(e.target.files?.[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void processFile(dropped);
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setPreviewRows([]);
    setHeaderError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const validRows = React.useMemo(
    () => previewRows.filter((r) => r.valid),
    [previewRows],
  );
  const invalidRows = React.useMemo(
    () => previewRows.filter((r) => !r.valid),
    [previewRows],
  );

  const handleCommitImport = async () => {
    if (validRows.length === 0 || submittingRef.current) return;
    submittingRef.current = true;
    setImporting(true);
    onError(null);
    onToast(null);
    setImportResult(null);

    try {
      const result = await importAttendancesBulk({
        rows: validRows.map((r) => ({
          employee_code: r.employee_code,
          work_date: r.work_date,
          check_in: r.check_in,
          check_out: r.check_out || null,
          notes: r.notes || null,
        })),
        mode: duplicateMode,
        companyId: activeCompanyId,
      });

      setImportResult(result);
      onToast(
        `Impor absensi selesai: ${result.inserted_count} ditambahkan, ${result.updated_count} diperbarui, ${result.skipped_count} dilewati, ${result.failed_count} gagal.`,
      );
      handleClearFile();
      await onImported();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Gagal mengimpor data absensi massal.',
      );
    } finally {
      submittingRef.current = false;
      setImporting(false);
    }
  };

  const handleDownloadInvalidRows = () => {
    const csv = buildSafeCsv(
      ['baris', 'employee_code', 'work_date', 'check_in', 'check_out', 'alasan'],
      invalidRows.map((r) => ({
        baris: r.rowNumber,
        employee_code: r.employee_code,
        work_date: r.work_date,
        check_in: r.check_in,
        check_out: r.check_out,
        alasan: r.reason ?? 'Tidak valid',
      })),
    );
    triggerCsvDownload('absensi-baris-bermasalah.csv', csv);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  };

  return (
    <div className="space-y-4">
      <section className="rounded-[10px] border border-border bg-card p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              Impor Absensi Massal (CSV &amp; Excel .xlsx)
            </h2>
            <p className="text-xs text-muted-foreground">
              Kolom standar: <code>employee_code</code>, <code>work_date</code>,{' '}
              <code>check_in</code>, <code>check_out</code> (opsional), <code>notes</code>{' '}
              (opsional) — mendukung alias Bahasa Indonesia (<code>kode_karyawan</code>,{' '}
              <code>tanggal</code>, <code>jam_masuk</code>, <code>jam_pulang</code>,{' '}
              <code>catatan</code>). Perhitungan telat &amp; pulang awal otomatis mengikuti
              shift atau jam kantor ({activeTimezone}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadCsvTemplate}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Unduh Template CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadXlsxTemplate}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Unduh Template Excel (.xlsx)
            </Button>
          </div>
        </div>

        {/* Duplicate Mode Selector */}
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-foreground">
            Penanganan data duplikat (karyawan &amp; tanggal kerja yang sama)
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label
              htmlFor="att-import-mode-skip"
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors',
                duplicateMode === 'skip'
                  ? 'border-primary bg-accent/40'
                  : 'border-border bg-card hover:bg-secondary/40',
              )}
            >
              <input
                id="att-import-mode-skip"
                type="radio"
                name="attendance_duplicate_mode"
                value="skip"
                checked={duplicateMode === 'skip'}
                onChange={() => setDuplicateMode('skip')}
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
              />
              <span className="space-y-0.5 text-xs">
                <span className="block font-semibold text-foreground">
                  Lewati jika tanggal sudah ada
                </span>
                <span className="block text-muted-foreground">
                  Aman untuk impor rutin; catatan absensi eksisting tetap dipertahankan.
                </span>
              </span>
            </label>

            <label
              htmlFor="att-import-mode-overwrite"
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors',
                duplicateMode === 'overwrite'
                  ? 'border-primary bg-accent/40'
                  : 'border-border bg-card hover:bg-secondary/40',
              )}
            >
              <input
                id="att-import-mode-overwrite"
                type="radio"
                name="attendance_duplicate_mode"
                value="overwrite"
                checked={duplicateMode === 'overwrite'}
                onChange={() => setDuplicateMode('overwrite')}
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
              />
              <span className="space-y-0.5 text-xs">
                <span className="block font-semibold text-foreground">
                  Timpa data yang sudah ada
                </span>
                <span className="block text-muted-foreground">
                  Perbarui jam masuk/pulang dan hitung ulang telat/pulang awal untuk tanggal
                  yang sama.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        {/* Dropzone */}
        <label
          htmlFor="attendance-import-file"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors',
            isDragging
              ? 'border-primary bg-accent/50'
              : 'border-border-strong bg-secondary/30 hover:border-primary/70 hover:bg-accent/25',
          )}
        >
          <input
            ref={fileInputRef}
            id="attendance-import-file"
            name="attendance_import_file"
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Pilih file CSV atau Excel absensi"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground">
            Seret berkas CSV atau Excel (.xlsx) ke sini atau klik untuk memilih
          </p>
          <p className="text-xs text-muted-foreground">
            Maksimal {ATTENDANCE_IMPORT_MAX_ROWS.toLocaleString('id-ID')} baris per unggahan ·
            CSV maks 1 MB · Excel (.xlsx) maks 2 MB
          </p>
        </label>

        {selectedFile ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate font-medium text-foreground">{selectedFile.name}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                ({formatFileSize(selectedFile.size)})
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearFile}
              aria-label="Hapus berkas absensi terpilih"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Hapus
            </button>
          </div>
        ) : null}

        {headerError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
          >
            {headerError}
          </div>
        ) : null}

        {/* Pre-save Validation & Preview Table */}
        {previewRows.length > 0 ? (
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-foreground tabular-nums">
                Total Baris: <strong>{previewRows.length}</strong> ·{' '}
                <span className="text-[var(--success-text)]">
                  Valid: <strong>{validRows.length}</strong>
                </span>{' '}
                ·{' '}
                <span className="text-[var(--danger-text)]">
                  Bermasalah: <strong>{invalidRows.length}</strong>
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {invalidRows.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadInvalidRows}
                  >
                    Unduh baris bermasalah
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  disabled={validRows.length === 0 || importing}
                  onClick={() => void handleCommitImport()}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  {importing
                    ? 'Mengimpor absensi…'
                    : `Impor ${validRows.length} Baris Valid`}
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                    <th className="p-2.5">Baris</th>
                    <th className="p-2.5">Kode Karyawan</th>
                    <th className="p-2.5">Tanggal</th>
                    <th className="p-2.5">Masuk</th>
                    <th className="p-2.5">Pulang</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {previewRows.slice(0, PREVIEW_LIMIT).map((row) => (
                    <tr key={row.rowNumber} className="hover:bg-secondary/30">
                      <td className="p-2.5 tabular-nums text-muted-foreground">
                        {row.rowNumber}
                      </td>
                      <td className="p-2.5 font-medium text-foreground">
                        {row.employee_code || '—'}
                      </td>
                      <td className="p-2.5 tabular-nums">{row.work_date || '—'}</td>
                      <td className="p-2.5 tabular-nums">{row.check_in || '—'}</td>
                      <td className="p-2.5 tabular-nums">{row.check_out || '—'}</td>
                      <td className="p-2.5">
                        {row.valid ? (
                          <StatusChip label="Valid" tone="success" variant="subtle" />
                        ) : (
                          <StatusChip label="Bermasalah" tone="danger" variant="badge" />
                        )}
                      </td>
                      <td className="p-2.5 text-muted-foreground">
                        {row.reason ?? (row.notes || 'Siap diimpor')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {previewRows.length > PREVIEW_LIMIT ? (
              <p className="text-[11px] text-muted-foreground tabular-nums">
                Menampilkan {PREVIEW_LIMIT} baris pertama dari {previewRows.length} baris.
                Seluruh {validRows.length} baris valid akan dikirim saat Anda menekan tombol
                impor.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Post-Import Result Summary & Server Rejections */}
        {importResult ? (
          <div
            role="status"
            aria-label="Ringkasan hasil impor absensi"
            className="space-y-3 rounded-lg border border-border bg-secondary/35 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {importResult.failed_count > 0 ? (
                  <AlertTriangle
                    className="h-4 w-4 text-[var(--warning-text)]"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="h-4 w-4 text-[var(--success-text)]"
                    aria-hidden="true"
                  />
                )}
                <h3 className="text-sm font-semibold text-foreground">
                  Ringkasan Hasil Impor Absensi
                </h3>
              </div>
              {importResult.facts_refreshed ? (
                <StatusChip
                  label="Analitik & Payroll Tersinkronisasi"
                  tone="success"
                  variant="subtle"
                />
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] text-muted-foreground">Ditambahkan</p>
                <p className="text-lg font-semibold text-[var(--success-text)] tabular-nums">
                  {importResult.inserted_count}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] text-muted-foreground">Diperbarui</p>
                <p className="text-lg font-semibold text-primary tabular-nums">
                  {importResult.updated_count}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] text-muted-foreground">Dilewati</p>
                <p className="text-lg font-semibold text-foreground tabular-nums">
                  {importResult.skipped_count}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] text-muted-foreground">Gagal</p>
                <p className="text-lg font-semibold text-[var(--danger-text)] tabular-nums">
                  {importResult.failed_count}
                </p>
              </div>
            </div>

            {importResult.errors.length > 0 ? (
              <div className="space-y-2 pt-1">
                <p className="text-xs font-semibold text-[var(--danger-text)]">
                  Baris ditolak oleh server ({importResult.errors.length}):
                </p>
                <div className="overflow-x-auto rounded-lg border border-[var(--danger-border)] bg-card">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
                        <th className="p-2">Baris</th>
                        <th className="p-2">Kode Karyawan</th>
                        <th className="p-2">Tanggal</th>
                        <th className="p-2">Alasan Penolakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {importResult.errors.map((errItem, idx) => (
                        <tr key={`${errItem.row_index}-${idx}`}>
                          <td className="p-2 tabular-nums">{errItem.row_index}</td>
                          <td className="p-2 font-medium">{errItem.employee_code || '—'}</td>
                          <td className="p-2 tabular-nums">{errItem.work_date || '—'}</td>
                          <td className="p-2 text-[var(--danger-text)]">{errItem.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
