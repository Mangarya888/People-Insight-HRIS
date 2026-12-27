import * as React from 'react';
import { Eye, X } from 'lucide-react';
import { ExportDropdown } from '@/components/common/ExportDropdown';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getHrReport,
  logReportExport,
  type ReportExportLog,
} from '@/features/analytics/analyticsService';
import {
  buildReportCatalog,
  normalizeReportRows,
  type ReportCategory,
  type ReportDefinition,
} from '@/features/data-management/components/reportCatalog';
import {
  runContractExpiryReport,
  runDailyAttendanceExceptionsReport,
} from '@/features/data-management/customReportService';
import { buildSafeCsv, triggerCsvDownload } from '@/lib/csv';
import { formatDateID } from '@/lib/format';
import { addDaysISO, formatTimeInTimezone } from '@/lib/geo';
import { triggerReportPdfDownload } from '@/lib/reportPdf';
import { buildSafeXlsxBytes, triggerXlsxDownload } from '@/lib/xlsx';
import type { Department } from '@/types/domain';

const PREVIEW_PAGE_SIZE = 10;

type DateRangePresetKey = 'today' | 'last_7_days' | 'this_month' | 'last_month';

const DATE_PRESETS: ReadonlyArray<{ key: DateRangePresetKey; label: string }> = [
  { key: 'today', label: 'Hari Ini' },
  { key: 'last_7_days', label: '7 Hari Terakhir' },
  { key: 'this_month', label: 'Bulan Ini' },
  { key: 'last_month', label: 'Bulan Lalu' },
];

function computeReportDatePreset(
  preset: DateRangePresetKey,
  todayIso: string,
): { start: string; end: string } {
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : '2026-01-01';
  if (preset === 'today') {
    return { start: safeToday, end: safeToday };
  }
  if (preset === 'last_7_days') {
    return { start: addDaysISO(safeToday, -6), end: safeToday };
  }
  if (preset === 'this_month') {
    return { start: `${safeToday.slice(0, 7)}-01`, end: safeToday };
  }
  // last_month: full previous calendar month
  const [yStr, mStr] = safeToday.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1..12
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const prevMonthPad = String(prevMonth).padStart(2, '0');
  const lastDayPad = String(lastDay).padStart(2, '0');
  return {
    start: `${prevYear}-${prevMonthPad}-01`,
    end: `${prevYear}-${prevMonthPad}-${lastDayPad}`,
  };
}

interface ReportsExportTabProps {
  departments: Department[];
  exportLogs: ReportExportLog[];
  activeCompanyId?: string | null;
  activeCompanyName: string | undefined;
  activeCurrency: string;
  activeTimezone: string;
  todayIso: string;
  canReportEmployees: boolean;
  canReportOrg: boolean;
  canReportAttendance: boolean;
  canReportLeave: boolean;
  canReportOvertime: boolean;
  canReportPayroll: boolean;
  canReportManagement: boolean;
  onRefreshLogs: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function ReportsExportTab({
  departments,
  exportLogs,
  activeCompanyId,
  activeCompanyName,
  activeCurrency,
  activeTimezone,
  todayIso,
  canReportEmployees,
  canReportOrg,
  canReportAttendance,
  canReportLeave,
  canReportOvertime,
  canReportPayroll,
  canReportManagement,
  onRefreshLogs,
  onError,
  onToast,
}: ReportsExportTabProps) {
  const [repCategory, setRepCategory] = React.useState<ReportCategory>('all');
  const [repDeptId, setRepDeptId] = React.useState('');
  const [repStart, setRepStart] = React.useState(() => `${todayIso.slice(0, 7)}-01`);
  const [repEnd, setRepEnd] = React.useState(todayIso);
  const [exportingKey, setExportingKey] = React.useState<string | null>(null);
  const [previewReport, setPreviewReport] = React.useState<{
    def: ReportDefinition;
    rows: Record<string, unknown>[];
    page: number;
  } | null>(null);

  const reportCatalog = React.useMemo(
    () =>
      buildReportCatalog({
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
      }),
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
    onError(null);
    onToast(null);
    const key = `${def.type}:${action}`;
    setExportingKey(key);
    try {
      const rows =
        def.type === 'daily_attendance_exceptions'
          ? await runDailyAttendanceExceptionsReport({
              startDate: repStart || null,
              endDate: repEnd || null,
              departmentId: repDeptId || null,
              companyId: activeCompanyId,
              timezone: activeTimezone,
              todayIso,
            })
          : def.type === 'contract_expiry'
            ? await runContractExpiryReport({
                startDate: repStart || null,
                endDate: repEnd || null,
                departmentId: repDeptId || null,
                companyId: activeCompanyId,
                todayIso,
              })
            : normalizeReportRows(
                def.type,
                await getHrReport(
                  def.type,
                  repStart || null,
                  repEnd || null,
                  repDeptId || null,
                ),
              );
      if (rows.length === 0) {
        onError(`Tidak ada data untuk "${def.title}" pada rentang/filter yang dipilih.`);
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
        onToast(`Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (CSV).`);
      } else if (action === 'xlsx') {
        const bytes = buildSafeXlsxBytes(
          def.title,
          def.columns.map((c) => ({ key: c.key, label: c.label })),
          rows,
          [
            `PeopleInsight — ${def.title} (${activeCompanyName ?? 'Perusahaan Aktif'})`,
            `Rentang: ${repStart || 'Semua'} s.d. ${repEnd || 'Semua'} · Mata uang: ${activeCurrency} · Data sintetis (non-filing)`,
          ],
        );
        triggerXlsxDownload(`${def.fileBase}.xlsx`, bytes);
        onToast(
          `Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (Excel .xlsx).`,
        );
      } else {
        triggerReportPdfDownload(`${def.fileBase}.pdf`, {
          title: def.title,
          subtitle: `Rentang ${repStart || 'Semua'} s.d. ${repEnd || 'Semua'}`,
          companyLabel: `${activeCompanyName ?? 'PeopleInsight'} (${activeCurrency})`,
          currency: activeCurrency,
          columns: def.columns,
          rows,
        });
        onToast(`Laporan "${def.title}" (${rows.length} baris) berhasil diunduh (PDF).`);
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
      await onRefreshLogs();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memproses laporan.');
    } finally {
      setExportingKey(null);
    }
  };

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
    <div className="space-y-5">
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
            name="rep_dept"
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
            name="rep_cat"
            value={repCategory}
            onChange={(e) => setRepCategory(e.target.value as ReportCategory)}
            className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">
              Semua kategori ({reportCatalog.filter((r) => r.allowed).length})
            </option>
            <option value="employee">Karyawan</option>
            <option value="attendance">Absensi</option>
            <option value="leave">Cuti &amp; Izin</option>
            <option value="overtime">Lembur</option>
            <option value="payroll">Payroll Final</option>
            <option value="management">Manajemen &amp; Grup</option>
          </select>
        </div>
        <div className="w-full flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-muted-foreground">Rentang cepat:</span>
          {DATE_PRESETS.map((preset) => {
            const range = computeReportDatePreset(preset.key, todayIso);
            const active = repStart === range.start && repEnd === range.end;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setRepStart(range.start);
                  setRepEnd(range.end);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-primary bg-accent text-foreground font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <p className="w-full text-xs text-muted-foreground">
          Semua ekspor bebas NIK, telepon, alamat, koordinat GPS mentah, dinetralkan dari formula
          injection, dan dicatat ke audit trail ekspor.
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
              <ExportDropdown
                align="left"
                disabled={Boolean(exportingKey?.startsWith(`${rep.type}:`))}
                onExport={(format) => void handleRunReport(rep, format)}
              />
            </div>
          </div>
        ))}
      </div>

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
                        prev
                          ? { ...prev, page: Math.min(previewTotalPages, prev.page + 1) }
                          : null,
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
  );
}
