import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, Upload } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { AdminAttendanceCorrectionsPage } from '@/features/attendance/AdminAttendanceCorrectionsPage';
import {
  createAttendancePhotoSignedUrl,
  listAdminAttendances,
} from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { usePermission } from '@/features/rbac/usePermission';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone, getTodayInTimezoneISO } from '@/lib/geo';
import type { AttendanceRecord } from '@/types/domain';

function isRecordIncomplete(rec: AttendanceRecord, timeZone: string): boolean {
  if (rec.check_out_at) return false;
  const today = getTodayInTimezoneISO(timeZone);
  if (rec.work_date < today) return true;
  const nowLocalTime = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
  return nowLocalTime > rec.scheduled_end;
}

type AttendanceStatusFilter = 'all' | 'present' | 'late' | 'incomplete';

function parseAttendanceStatusParam(raw: string | null): AttendanceStatusFilter | null {
  if (raw === 'all' || raw === 'present' || raw === 'late' || raw === 'incomplete') {
    return raw;
  }
  return null;
}

function parseIsoDateParam(raw: string | null): string | null {
  if (!raw) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

export function AdminAttendancePage() {
  const { activeCompanyId, companies } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const canManageAttendance = usePermission('attendance.manage', 'any').allowed;
  const canApproveAttendance = usePermission('attendance.approve', 'any').allowed;
  const canViewCorrectionsTab = canManageAttendance || canApproveAttendance;
  const urlTabParam = searchParams.get('tab');
  const [pageTab, setPageTab] = React.useState<'daily' | 'corrections'>(() =>
    urlTabParam === 'corrections' && canViewCorrectionsTab ? 'corrections' : 'daily',
  );
  const urlDateParam = parseIsoDateParam(searchParams.get('date'));
  const urlStatusParam = parseAttendanceStatusParam(searchParams.get('status'));
  const [dateFilter, setDateFilter] = React.useState(
    () => urlDateParam ?? getTodayInTimezoneISO(activeTimezone),
  );
  const [searchQuery, setSearchQuery] = React.useState('');
  const [departmentFilter, setDepartmentFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<AttendanceStatusFilter>(
    () => urlStatusParam ?? 'all',
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [records, setRecords] = React.useState<AttendanceRecord[]>([]);

  React.useEffect(() => {
    if (urlTabParam === 'corrections' && canViewCorrectionsTab) {
      setPageTab('corrections');
    } else if (urlTabParam === 'daily') {
      setPageTab('daily');
    }
  }, [urlTabParam, canViewCorrectionsTab]);

  const handlePageTabChange = (next: 'daily' | 'corrections') => {
    setPageTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'daily') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  React.useEffect(() => {
    if (urlDateParam !== null) {
      setDateFilter(urlDateParam);
    }
    if (urlStatusParam !== null) {
      setStatusFilter(urlStatusParam);
    }
  }, [urlDateParam, urlStatusParam]);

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
        setErrorMsg(mapFriendlyError(err, 'Gagal memuat catatan absensi.'));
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

  const departmentOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of records) {
      if (rec.department?.id && rec.department.name) {
        map.set(rec.department.id, rec.department.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [records]);

  const filteredRecords = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (q) {
        const name = (rec.employee?.full_name ?? '').toLowerCase();
        const code = (rec.employee?.employee_code ?? '').toLowerCase();
        if (!name.includes(q) && !code.includes(q)) return false;
      }
      if (departmentFilter && rec.department?.id !== departmentFilter) {
        return false;
      }
      if (statusFilter !== 'all') {
        const incomplete = isRecordIncomplete(rec, activeTimezone);
        if (statusFilter === 'incomplete' && !incomplete) return false;
        if (statusFilter === 'late' && (incomplete || rec.late_minutes <= 0)) return false;
        if (statusFilter === 'present' && (incomplete || rec.late_minutes > 0)) return false;
      }
      return true;
    });
  }, [records, searchQuery, departmentFilter, statusFilter, activeTimezone]);

  const statusCounts = React.useMemo(() => {
    let present = 0;
    let late = 0;
    let incomplete = 0;
    for (const rec of records) {
      if (isRecordIncomplete(rec, activeTimezone)) {
        incomplete += 1;
      } else if (rec.late_minutes > 0) {
        late += 1;
      } else {
        present += 1;
      }
    }
    return { all: records.length, present, late, incomplete };
  }, [records, activeTimezone]);

  const hasExtraFilters = Boolean(searchQuery.trim() || departmentFilter || statusFilter !== 'all');

  const openDetail = async (rec: AttendanceRecord) => {
    setSelected(rec);
    setInPhotoUrl(null);
    setOutPhotoUrl(null);
    try {
      if (rec.in_photo_path) {
        const inUrl = await createAttendancePhotoSignedUrl(rec.in_photo_path);
        setInPhotoUrl(inUrl);
      }
      if (rec.out_photo_path) {
        const outUrl = await createAttendancePhotoSignedUrl(rec.out_photo_path);
        setOutPhotoUrl(outUrl);
      }
    } catch {
      // Handled by fallback message in drawer
    }
  };

  return (
    <AppShell role="admin" pageTitle="Absensi">
      <div className="space-y-5">
        <PageHeader
          title="Absensi"
          description="Pantau catatan kehadiran harian, keterlambatan, bukti foto privat, dan pengajuan koreksi absensi."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <RealtimeLiveBadge status={realtimeStatus} />
              {canManageAttendance ? (
                <Link to="/admin/data?tab=import-attendance">
                  <Button variant="outline" size="sm">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Impor Absensi
                  </Button>
                </Link>
              ) : null}
            </div>
          }
        />

        {canViewCorrectionsTab ? (
          <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={pageTab === 'daily'}
              onClick={() => handlePageTabChange('daily')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                pageTab === 'daily'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Catatan Harian
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pageTab === 'corrections'}
              onClick={() => handlePageTabChange('corrections')}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                pageTab === 'corrections'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Koreksi Absensi
            </button>
          </div>
        ) : null}

        {pageTab === 'corrections' && canViewCorrectionsTab ? (
          <AdminAttendanceCorrectionsPage embedded />
        ) : (
        <>
        {/* [SIMP-10] Clickable Quick Status Summary Pills */}
        <div
          role="group"
          aria-label="Ringkasan status absensi cepat"
          className="flex flex-wrap items-center gap-2"
        >
          {(
            [
              { id: 'all', label: 'Semua', count: statusCounts.all },
              { id: 'present', label: 'Tepat waktu', count: statusCounts.present },
              { id: 'late', label: 'Terlambat', count: statusCounts.late },
              { id: 'incomplete', label: 'Belum lengkap', count: statusCounts.incomplete },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              aria-pressed={statusFilter === pill.id}
              onClick={() => setStatusFilter(pill.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                statusFilter === pill.id
                  ? 'border-primary bg-accent text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{pill.label}</span>
              <span className="tabular-nums font-semibold">{pill.count}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label
              htmlFor="att-date-filter"
              className="block text-xs font-medium text-foreground"
            >
              Tanggal absensi
            </label>
            <div className="w-44">
              <Input
                id="att-date-filter"
                type="date"
                aria-label="Filter tanggal absensi"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="att-search" className="block text-xs font-medium text-foreground">
              Cari karyawan
            </label>
            <div className="w-52">
              <Input
                id="att-search"
                type="search"
                aria-label="Cari karyawan absensi"
                placeholder="Nama atau kode…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="att-dept-filter" className="block text-xs font-medium text-foreground">
              Departemen
            </label>
            <select
              id="att-dept-filter"
              name="att_dept_filter"
              aria-label="Filter departemen absensi"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-sm text-foreground"
            >
              <option value="">Semua departemen</option>
              {departmentOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="att-status-filter" className="block text-xs font-medium text-foreground">
              Status
            </label>
            <select
              id="att-status-filter"
              name="att_status_filter"
              aria-label="Filter status absensi"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'present' | 'late' | 'incomplete')
              }
              className="h-9 rounded-lg border border-input bg-card pl-3 pr-8 text-sm text-foreground"
            >
              <option value="all">Semua status</option>
              <option value="present">Hadir tepat waktu</option>
              <option value="late">Terlambat</option>
              <option value="incomplete">Belum lengkap</option>
            </select>
          </div>
          {dateFilter ? (
            <Button variant="outline" size="sm" onClick={() => setDateFilter('')}>
              Semua tanggal terbaru
            </Button>
          ) : null}
          {hasExtraFilters ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setDepartmentFilter('');
                setStatusFilter('all');
              }}
            >
              Reset filter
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
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center">
                        <div className="mx-auto max-w-md space-y-2.5">
                          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
                            <Clock className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <p className="text-sm font-medium text-foreground">
                            Belum ada catatan absensi yang cocok dengan filter ini.
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Ubah kata kunci pencarian, tampilkan seluruh tanggal terbaru, atau
                            pastikan lokasi &amp; jam kerja kantor sudah diatur.
                          </p>
                          <div className="flex flex-wrap justify-center gap-2 pt-1">
                            {dateFilter ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setDateFilter('')}
                              >
                                Lihat semua tanggal terbaru
                              </Button>
                            ) : null}
                            <Link to="/admin/settings">
                              <Button variant="outline" size="sm">
                                Pengaturan kantor
                              </Button>
                            </Link>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((rec) => {
                      const incomplete = isRecordIncomplete(rec, activeTimezone);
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
                          <td className="px-4 py-3 tabular-nums">
                            {formatTimeInTimezone(rec.check_in_at, activeTimezone)}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {formatTimeInTimezone(rec.check_out_at, activeTimezone)}
                          </td>
                          <td className="px-4 py-3">
                            {incomplete ? (
                              <StatusChip label="Belum lengkap" tone="warning" variant="badge" />
                            ) : rec.late_minutes > 0 ? (
                              <StatusChip label="Terlambat" tone="warning" variant="badge" />
                            ) : (
                              <StatusChip label="Hadir" tone="success" variant="subtle" />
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
        <Modal
          open={Boolean(selected)}
          onClose={() => setSelected(null)}
          variant="drawer"
          size="lg"
          title={selected?.employee?.full_name ?? 'Karyawan'}
          subtitle={
            selected
              ? `${formatDateID(selected.work_date)} · Jadwal ${selected.scheduled_start.slice(0, 5)}–${selected.scheduled_end.slice(0, 5)} (${activeTimezone})`
              : undefined
          }
          ariaLabel="Bukti absensi privat"
          closeButtonLabel="Tutup bukti absensi"
        >
          {selected ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  Foto Masuk ({formatTimeInTimezone(selected.check_in_at, activeTimezone)})
                </p>
                {selected.in_photo_path ? (
                  <>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Jarak: {Math.round(selected.in_distance_m ?? 0)} m · Akurasi:{' '}
                      {Math.round(selected.in_accuracy_m ?? 0)} m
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
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Catatan absensi dari impor massal / koreksi manual (tanpa foto GPS).
                  </p>
                )}
              </div>

              {selected.check_out_at ? (
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="text-xs font-semibold text-foreground">
                    Foto Pulang ({formatTimeInTimezone(selected.check_out_at, activeTimezone)})
                  </p>
                  {selected.out_photo_path ? (
                    <>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Jarak:{' '}
                        {selected.out_distance_m !== null
                          ? `${Math.round(selected.out_distance_m)} m`
                          : '—'}{' '}
                        · Akurasi:{' '}
                        {selected.out_accuracy_m !== null
                          ? `${Math.round(selected.out_accuracy_m)} m`
                          : '—'}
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
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Catatan pulang dari impor massal / koreksi manual (tanpa foto GPS).
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </Modal>
        </>
        )}
      </div>
    </AppShell>
  );
}
