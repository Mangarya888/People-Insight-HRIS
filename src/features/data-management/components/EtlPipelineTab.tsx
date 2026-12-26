import * as React from 'react';
import { AlertTriangle, Play, RotateCcw, X } from 'lucide-react';
import { MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type EtlRun,
  refreshAttendanceFactsV2,
} from '@/features/analytics/analyticsService';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';

interface EtlPipelineTabProps {
  etlRuns: EtlRun[];
  activeTimezone: string;
  todayIso: string;
  onRefreshRuns: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function EtlPipelineTab({
  etlRuns,
  activeTimezone,
  todayIso,
  onRefreshRuns,
  onError,
  onToast,
}: EtlPipelineTabProps) {
  const [etlMode, setEtlMode] = React.useState<'incremental' | 'full'>('incremental');
  const [etlStart, setEtlStart] = React.useState('2026-11-01');
  const [etlEnd, setEtlEnd] = React.useState(todayIso);
  const [runningEtl, setRunningEtl] = React.useState(false);
  const [retryingRunId, setRetryingRunId] = React.useState<string | null>(null);
  const [showFullRefreshConfirm, setShowFullRefreshConfirm] = React.useState(false);
  const [selectedFailedRun, setSelectedFailedRun] = React.useState<EtlRun | null>(null);

  const lastSuccessRun = etlRuns.find(
    (r) => r.status === 'success' && r.run_type === 'attendance_facts',
  );
  const failedRunsCount = etlRuns.filter((r) => r.status === 'failed').length;
  const avgDurationMs = React.useMemo(() => {
    const withDur = etlRuns.filter(
      (r) => typeof r.duration_ms === 'number' && r.status === 'success',
    );
    if (withDur.length === 0) return 0;
    return Math.round(withDur.reduce((s, r) => s + (r.duration_ms ?? 0), 0) / withDur.length);
  }, [etlRuns]);

  const executeEtl = async (mode: 'incremental' | 'full') => {
    onError(null);
    onToast(null);
    setRunningEtl(true);
    setShowFullRefreshConfirm(false);
    try {
      const res = await refreshAttendanceFactsV2({
        startDate: mode === 'full' ? etlStart : null,
        endDate: mode === 'full' ? etlEnd : null,
        mode,
      });
      onToast(
        `ETL (${res.execution_mode}) selesai: ${res.rows_written} baris fakta ditulis (${res.range_start} s.d. ${res.range_end}) dalam ${res.duration_ms} ms.`,
      );
      await onRefreshRuns();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menjalankan ETL.');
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
    onError(null);
    onToast(null);
    setRetryingRunId(run.id);
    try {
      const res = await refreshAttendanceFactsV2({
        mode: 'retry',
        retryOfRunId: run.id,
      });
      onToast(
        `Retry job selesai: ${res.rows_written} baris fakta ditulis dalam ${res.duration_ms} ms.`,
      );
      setSelectedFailedRun(null);
      await onRefreshRuns();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal mengulang job ETL.');
    } finally {
      setRetryingRunId(null);
    }
  };

  return (
    <div className="space-y-5">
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
          helper={
            failedRunsCount > 0 ? 'Tersedia aksi Retry pada tabel' : 'Nol kegagalan tercatat'
          }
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
            name="etl_mode"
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
                max={todayIso}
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

      {showFullRefreshConfirm ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Full Refresh ETL"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="h-5 w-5 text-[var(--warning-text)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  Konfirmasi Full Refresh ETL
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Operasi ini akan membangun ulang seluruh fakta absensi harian pada rentang{' '}
                  <strong>{etlStart}</strong> s.d. <strong>{etlEnd}</strong> untuk perusahaan aktif
                  secara atomik dan idempoten. Lanjutkan?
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
  );
}
