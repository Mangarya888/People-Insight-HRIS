import * as React from 'react';
import { X } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  createAttendancePhotoSignedUrl,
  listAdminAttendances,
} from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { formatDateID } from '@/lib/format';
import { formatTimeWita, getTodayWitaISO } from '@/lib/geo';
import type { AttendanceRecord } from '@/types/domain';

function isRecordIncomplete(rec: AttendanceRecord): boolean {
  if (rec.check_out_at) return false;
  const today = getTodayWitaISO();
  if (rec.work_date < today) return true;
  const nowWitaTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
  return nowWitaTime > rec.scheduled_end;
}

export function AdminAttendancePage() {
  const { activeCompanyId } = useAuth();
  const [dateFilter, setDateFilter] = React.useState(getTodayWitaISO());
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [records, setRecords] = React.useState<AttendanceRecord[]>([]);

  const [selected, setSelected] = React.useState<AttendanceRecord | null>(null);
  const [inPhotoUrl, setInPhotoUrl] = React.useState<string | null>(null);
  const [outPhotoUrl, setOutPhotoUrl] = React.useState<string | null>(null);

  const loadRecords = React.useCallback(async (dateVal: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const data = await listAdminAttendances(dateVal || undefined);
      setRecords(data);
    } catch (err) {
      if (!silent) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat catatan absensi.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void loadRecords(dateFilter);
  }, [dateFilter, loadRecords]);

  const realtimeTables = React.useMemo(
    () => ['attendances', 'attendance_correction_requests'] as const,
    [],
  );
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadRecords(dateFilter, true);
  }, [dateFilter, loadRecords]);
  const realtimeStatus = useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    channelKey: 'admin-attendance',
  });

  const openDetail = async (rec: AttendanceRecord) => {
    setSelected(rec);
    setInPhotoUrl(null);
    setOutPhotoUrl(null);
    try {
      const inUrl = await createAttendancePhotoSignedUrl(rec.in_photo_path);
      setInPhotoUrl(inUrl);
      if (rec.out_photo_path) {
        const outUrl = await createAttendancePhotoSignedUrl(rec.out_photo_path);
        setOutPhotoUrl(outUrl);
      }
    } catch {
      // Handled by fallback message in drawer
    }
  };

  return (
    <AppShell role="admin" pageTitle="Absensi HR">
      <div className="space-y-5">
        <PageHeader
          title="Absensi karyawan"
          description="Pantau waktu server, keterlambatan, dan bukti foto privat (read-only)."
          action={<RealtimeLiveBadge status={realtimeStatus} />}
        />

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-44">
            <Input
              type="date"
              aria-label="Filter tanggal absensi"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
          {dateFilter ? (
            <Button variant="outline" size="sm" onClick={() => setDateFilter('')}>
              Tampilkan terbaru
            </Button>
          ) : null}
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            <span>{errorMsg}</span>
            <Button variant="outline" size="sm" onClick={() => void loadRecords(dateFilter)}>
              Coba lagi
            </Button>
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat data absensi…
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                    <th className="h-11 px-4">Tanggal</th>
                    <th className="h-11 px-4">Karyawan</th>
                    <th className="h-11 px-4">Departemen</th>
                    <th className="h-11 px-4">Masuk</th>
                    <th className="h-11 px-4">Pulang</th>
                    <th className="h-11 px-4">Status</th>
                    <th className="h-11 px-4 text-right">Telat</th>
                    <th className="h-11 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {records.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        Belum ada catatan absensi pada filter tanggal ini.
                      </td>
                    </tr>
                  ) : (
                    records.map((rec) => {
                      const incomplete = isRecordIncomplete(rec);
                      return (
                        <tr key={rec.id} className="hover:bg-secondary/40">
                          <td className="px-4 py-3 tabular-nums">{formatDateID(rec.work_date)}</td>
                          <td className="px-4 py-3 font-medium">
                            {rec.employee?.full_name ?? '—'}{' '}
                            <span className="text-xs text-muted-foreground">
                              ({rec.employee?.employee_code ?? '—'})
                            </span>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {rec.department?.name ?? '—'}
                          </td>
                          <td className="px-4 py-3 tabular-nums">{formatTimeWita(rec.check_in_at)}</td>
                          <td className="px-4 py-3 tabular-nums">{formatTimeWita(rec.check_out_at)}</td>
                          <td className="px-4 py-3">
                            {incomplete ? (
                              <StatusChip label="Belum lengkap" tone="warning" />
                            ) : rec.late_minutes > 0 ? (
                              <StatusChip label="Terlambat" tone="warning" />
                            ) : (
                              <StatusChip label="Hadir" tone="success" />
                            )}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {rec.late_minutes > 0 ? `${rec.late_minutes} mnt` : '0 mnt'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void openDetail(rec)}
                            >
                              Bukti
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Evidence Drawer */}
        {selected ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bukti absensi privat"
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
          >
            <div className="h-full w-full max-w-lg overflow-y-auto bg-card p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    {selected.employee?.full_name ?? 'Karyawan'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {formatDateID(selected.work_date)} · Jadwal {selected.scheduled_start.slice(0, 5)}–
                    {selected.scheduled_end.slice(0, 5)} WITA
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"
                  aria-label="Tutup bukti absensi"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-foreground">
                    Foto Masuk ({formatTimeWita(selected.check_in_at)})
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Jarak: {Math.round(selected.in_distance_m)} m · Akurasi:{' '}
                    {Math.round(selected.in_accuracy_m)} m
                  </p>
                  {inPhotoUrl ? (
                    <img
                      src={inPhotoUrl}
                      alt="Foto check-in"
                      className="max-h-60 w-full rounded-lg border border-border object-contain bg-secondary"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">Memuat tautan privat…</p>
                  )}
                </div>

                {selected.check_out_at ? (
                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="text-xs font-semibold text-foreground">
                      Foto Pulang ({formatTimeWita(selected.check_out_at)})
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Jarak: {selected.out_distance_m !== null ? `${Math.round(selected.out_distance_m)} m` : '—'} · Akurasi:{' '}
                      {selected.out_accuracy_m !== null ? `${Math.round(selected.out_accuracy_m)} m` : '—'}
                    </p>
                    {outPhotoUrl ? (
                      <img
                        src={outPhotoUrl}
                        alt="Foto check-out"
                        className="max-h-60 w-full rounded-lg border border-border object-contain bg-secondary"
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground">Memuat tautan privat…</p>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
