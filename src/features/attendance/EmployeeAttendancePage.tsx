import * as React from 'react';
import { AlertTriangle, Camera, CheckCircle2, MapPin, RotateCcw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import {
  getActiveOffice,
  getMyTodayApprovedLeave,
  getMyTodayAttendance,
  listMyAttendances,
  submitAttendance,
} from '@/features/attendance/attendanceService';
import { useAuth } from '@/features/auth/useAuth';
import { EmployeeScheduleView } from '@/features/workforce/EmployeeScheduleView';
import { listEmployeeSchedules } from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import {
  type BrowserPositionResult,
  calculateHaversineMeters,
  formatTimeInTimezone,
  getTimezoneShortLabel,
  getTodayInTimezoneISO,
  requestBrowserLocation,
} from '@/lib/geo';
import { captureAndCompressVideoFrame } from '@/lib/image';
import type {
  AttendanceRecord,
  EmployeeSchedule,
  LeaveRequest,
  OfficeLocation,
} from '@/types/domain';

type StepPhase = 'idle' | 'locating' | 'location_ready' | 'camera' | 'preview' | 'submitting' | 'done';

function formatLiveClockInTimezone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(date)
      .replace(/\./g, ':');
  } catch {
    return date.toTimeString().slice(0, 8);
  }
}

export function EmployeeAttendancePage() {
  const { context, companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);
  const employeeId = context?.employee_id ?? null;
  const [liveClock, setLiveClock] = React.useState(() =>
    formatLiveClockInTimezone(new Date(), activeTimezone),
  );

  React.useEffect(() => {
    setLiveClock(formatLiveClockInTimezone(new Date(), activeTimezone));
    const timer = window.setInterval(() => {
      setLiveClock(formatLiveClockInTimezone(new Date(), activeTimezone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeTimezone]);
  const [tab, setTab] = React.useState<'clock' | 'schedule' | 'history'>('clock');
  const [loading, setLoading] = React.useState(true);
  const [office, setOffice] = React.useState<OfficeLocation | null>(null);
  const [todayRecord, setTodayRecord] = React.useState<AttendanceRecord | null>(null);
  const [todayApprovedLeave, setTodayApprovedLeave] = React.useState<LeaveRequest | null>(null);
  const [schedules, setSchedules] = React.useState<EmployeeSchedule[]>([]);
  const [history, setHistory] = React.useState<AttendanceRecord[]>([]);

  const [phase, setPhase] = React.useState<StepPhase>('idle');
  const [position, setPosition] = React.useState<BrowserPositionResult | null>(null);
  const [distanceM, setDistanceM] = React.useState<number | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [photoBlob, setPhotoBlob] = React.useState<Blob | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = React.useState<string | null>(null);

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  const stopCameraTracks = React.useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  React.useEffect(() => {
    return () => {
      stopCameraTracks();
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [stopCameraTracks, photoPreviewUrl]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const today = getTodayInTimezoneISO(activeTimezone);
    const endRange = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    try {
      const [off, todayRec, approvedLv, hist, scheds] = await Promise.all([
        getActiveOffice(),
        getMyTodayAttendance(employeeId),
        getMyTodayApprovedLeave(employeeId),
        listMyAttendances(employeeId),
        listEmployeeSchedules({ startDate: today, endDate: endRange }).catch(
          () => [] as EmployeeSchedule[],
        ),
      ]);
      setOffice(off);
      setTodayRecord(todayRec);
      setTodayApprovedLeave(approvedLv);
      setHistory(hist);
      setSchedules(scheds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data absensi.');
    } finally {
      setLoading(false);
    }
  }, [activeTimezone, employeeId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const todayIso = getTodayInTimezoneISO(activeTimezone);
  const todaySchedule = schedules.find((s) => s.work_date === todayIso) ?? null;

  const attendanceMode: 'check_in' | 'check_out' | 'completed' = !todayRecord
    ? 'check_in'
    : !todayRecord.check_out_at
      ? 'check_out'
      : 'completed';

  const handleCheckLocation = async () => {
    if (!office) {
      setErrorMsg('Lokasi kantor belum dikonfigurasi oleh HR.');
      return;
    }
    setErrorMsg(null);
    setPhase('locating');
    try {
      const pos = await requestBrowserLocation();
      const dist = calculateHaversineMeters(
        pos.latitude,
        pos.longitude,
        office.latitude,
        office.longitude,
      );
      setPosition(pos);
      setDistanceM(dist);

      if (pos.accuracy > 50) {
        setErrorMsg(
          `Sinyal GPS perangkat belum cukup akurat (${Math.round(pos.accuracy)} m; syarat maksimal akurasi GPS 50 m — berbeda dengan radius kantor ${office.radius_m} m). Gunakan HP dengan GPS aktif di area terbuka atau dekat jendela lalu coba lagi.`,
        );
        setPhase('idle');
        return;
      }
      if (dist > office.radius_m) {
        setErrorMsg(
          `Lokasi Anda berada di luar radius absensi kantor (jarak ${Math.round(dist)} m / batas ${office.radius_m} m).`,
        );
        setPhase('idle');
        return;
      }

      setPhase('location_ready');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memeriksa lokasi.');
      setPhase('idle');
    }
  };

  const handleOpenCamera = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Browser Anda tidak mendukung akses kamera.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      setPhase('camera');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setErrorMsg(
        'Kamera tidak dapat diakses. Periksa izin kamera pada pengaturan browser Anda lalu coba lagi.',
      );
      stopCameraTracks();
      setPhase('location_ready');
    }
  };

  const handleCapturePhoto = async () => {
    if (!videoRef.current) return;
    setErrorMsg(null);
    try {
      const blob = await captureAndCompressVideoFrame(videoRef.current);
      stopCameraTracks();
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
      const url = URL.createObjectURL(blob);
      setPhotoBlob(blob);
      setPhotoPreviewUrl(url);
      setPhase('preview');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengambil foto.');
    }
  };

  const handleConfirmSubmit = async () => {
    if (!photoBlob || !position || !office || attendanceMode === 'completed') return;
    setErrorMsg(null);
    setPhase('submitting');

    try {
      let activePos = position;
      // Refresh location if > 60 seconds elapsed since capture (PRD M05)
      if (Date.now() - position.capturedAtMs > 60_000) {
        activePos = await requestBrowserLocation();
        setPosition(activePos);
      }

      const saved = await submitAttendance({
        mode: attendanceMode,
        latitude: activePos.latitude,
        longitude: activePos.longitude,
        accuracy: activePos.accuracy,
        photoBlob,
      });

      setTodayRecord(saved);
      setPhase('done');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat absensi.');
      setPhase('preview');
    }
  };

  const handleCancelCamera = () => {
    stopCameraTracks();
    setPhase('location_ready');
  };

  return (
    <AppShell role="employee" pageTitle="Absensi">
      <div className="space-y-5">
        <PageHeader
          title="Absensi mandiri"
          description="Validasi lokasi dan foto hanya aktif saat Anda melakukan check-in atau check-out."
        />

        <div className="border-b border-border flex gap-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'clock'}
            onClick={() => setTab('clock')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'clock'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Absen hari ini
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'schedule'}
            onClick={() => setTab('schedule')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'schedule'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Jadwal kerja ({schedules.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`border-b-2 pb-2.5 text-sm font-medium ${
              tab === 'history'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat ({history.length})
          </button>
        </div>

        {loading ? (
          <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground" aria-busy="true">
            Memuat status absensi…
          </div>
        ) : tab === 'schedule' ? (
          <EmployeeScheduleView schedules={schedules} loading={loading} />
        ) : tab === 'clock' ? (
          <div className="mx-auto max-w-xl space-y-4">
            {!office ? (
              <div className="rounded-[10px] border border-border bg-card p-5 text-sm text-muted-foreground">
                Lokasi kantor belum dikonfigurasi oleh HR. Hubungi admin untuk mengatur koordinat
                kantor di Pengaturan.
              </div>
            ) : !todayRecord && todaySchedule?.is_day_off ? (
              <div className="rounded-[10px] border border-[var(--info-border)] bg-[var(--info-bg)] p-5 space-y-2 text-sm text-[var(--info-text)]">
                <p className="font-semibold">Hari ini merupakan jadwal libur (Day Off)</p>
                <p className="text-xs">
                  Sesuai jadwal shift tanggal <strong>{formatDateID(todayIso)}</strong>, Anda sedang
                  libur sehingga absensi reguler tidak diperlukan.
                </p>
              </div>
            ) : !todayRecord && todayApprovedLeave ? (
              <div className="rounded-[10px] border border-[var(--info-border)] bg-[var(--info-bg)] p-5 space-y-2 text-sm text-[var(--info-text)]">
                <p className="font-semibold">Absensi tidak tersedia hari ini</p>
                <p className="text-xs">
                  Anda memiliki pengajuan izin yang sudah disetujui untuk tanggal{' '}
                  <strong>{formatDateID(todayIso)}</strong> (
                  {formatDateID(todayApprovedLeave.start_date)} –{' '}
                  {formatDateID(todayApprovedLeave.end_date)}). Sesuai aturan, absensi check-in
                  diblokir saat izin disetujui.
                </p>
              </div>
            ) : attendanceMode === 'completed' || phase === 'done' ? (
              <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] p-4 text-[var(--success-text)]">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold">
                      {todayRecord?.check_out_at
                        ? 'Absensi masuk dan pulang hari ini sudah lengkap'
                        : 'Absensi masuk berhasil tercatat'}
                    </p>
                    <p className="mt-1 text-xs tabular-nums">
                      Masuk: {formatTimeInTimezone(todayRecord?.check_in_at, activeTimezone)} · Pulang:{' '}
                      {formatTimeInTimezone(todayRecord?.check_out_at, activeTimezone)}
                    </p>
                  </div>
                </div>
                {todayRecord && !todayRecord.check_out_at ? (
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    onClick={() => {
                      setPhotoBlob(null);
                      setPhase('idle');
                    }}
                  >
                    Lanjut ke Absen pulang
                  </Button>
                ) : null}
              </section>
            ) : (
              <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">{office.name}</h2>
                    <p className="text-xs text-muted-foreground">
                      Radius {office.radius_m} m ·{' '}
                      {todaySchedule && !todaySchedule.is_day_off && todaySchedule.shift
                        ? `Shift ${todaySchedule.shift.name}: ${todaySchedule.shift.start_time.slice(0, 5)}–${todaySchedule.shift.end_time.slice(0, 5)} ${tzLabel}`
                        : `Jadwal ${office.work_start.slice(0, 5)}–${office.work_end.slice(0, 5)} ${tzLabel}`}
                    </p>
                  </div>
                  <StatusChip
                    label={attendanceMode === 'check_in' ? 'Check-in' : 'Check-out'}
                    tone="info"
                  />
                </div>

                {/* ELEV-10: Live local clock & clear geofence radius status */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">
                      Waktu lokal ({tzLabel})
                    </p>
                    <p
                      data-testid="ess-live-clock"
                      className="text-xl font-semibold tracking-tight text-foreground tabular-nums"
                    >
                      {liveClock}
                    </p>
                  </div>
                  <StatusChip
                    label={
                      distanceM !== null
                        ? distanceM <= office.radius_m
                          ? `Dalam radius · ${Math.round(distanceM)} m / ${office.radius_m} m`
                          : `Di luar radius · ${Math.round(distanceM)} m / ${office.radius_m} m`
                        : `Geofence ${office.radius_m} m`
                    }
                    tone={
                      distanceM === null
                        ? 'neutral'
                        : distanceM <= office.radius_m
                          ? 'success'
                          : 'danger'
                    }
                  />
                </div>

                {errorMsg ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                ) : null}

                {phase === 'idle' || phase === 'locating' ? (
                  <Button
                    size="lg"
                    className="min-h-[48px] w-full text-sm font-semibold"
                    onClick={() => void handleCheckLocation()}
                    disabled={phase === 'locating'}
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {phase === 'locating'
                      ? 'Memeriksa lokasi…'
                      : attendanceMode === 'check_in'
                        ? 'Periksa lokasi & Check-in'
                        : 'Periksa lokasi & Check-out'}
                  </Button>
                ) : null}

                {phase === 'location_ready' && position && distanceM !== null ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] p-3.5 text-xs text-[var(--success-text)]">
                      <p className="font-medium">Lokasi memenuhi syarat absensi</p>
                      <p className="mt-1 tabular-nums">
                        Estimasi jarak: {Math.round(distanceM)} m / {office.radius_m} m · Akurasi
                        GPS: {Math.round(position.accuracy)} m
                      </p>
                    </div>
                    <Button
                      size="lg"
                      className="min-h-[48px] w-full text-sm font-semibold"
                      onClick={() => void handleOpenCamera()}
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      Buka kamera
                    </Button>
                    <Button
                      variant="outline"
                      size="lg"
                      className="min-h-[48px] w-full"
                      onClick={() => void handleCheckLocation()}
                    >
                      Periksa ulang lokasi
                    </Button>
                  </div>
                ) : null}

                {phase === 'camera' ? (
                  <div className="space-y-3">
                    <div className="overflow-hidden rounded-lg border border-border bg-black">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="aspect-[4/3] w-full object-contain"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Pengujian demo dapat memakai objek nonidentitas sesuai persetujuan tim.
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Button size="lg" onClick={() => void handleCapturePhoto()}>
                        Ambil foto
                      </Button>
                      <Button variant="outline" size="lg" onClick={handleCancelCamera}>
                        Batal
                      </Button>
                    </div>
                  </div>
                ) : null}

                {(phase === 'preview' || phase === 'submitting') && photoPreviewUrl ? (
                  <div className="space-y-3">
                    <img
                      src={photoPreviewUrl}
                      alt="Pratinjau foto absensi"
                      className="aspect-[4/3] w-full rounded-lg border border-border bg-secondary object-contain"
                    />
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Ukuran foto: {photoBlob ? `${Math.round(photoBlob.size / 1024)} KB` : '—'} ·
                      Waktu pencatatan ditentukan oleh server ({tzLabel}).
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Button
                        size="lg"
                        className="min-h-[48px] font-semibold"
                        onClick={() => void handleConfirmSubmit()}
                        disabled={phase === 'submitting'}
                      >
                        {phase === 'submitting'
                          ? 'Mengirim absensi…'
                          : attendanceMode === 'check_in'
                            ? 'Konfirmasi absen masuk'
                            : 'Konfirmasi absen pulang'}
                      </Button>
                      <Button
                        variant="outline"
                        size="lg"
                        disabled={phase === 'submitting'}
                        onClick={() => void handleOpenCamera()}
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        Ambil ulang
                      </Button>
                    </div>
                  </div>
                ) : null}
              </section>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Mobile stacked cards (< 640px) — zero horizontal overflow on 390px */}
            <div data-testid="mobile-attendance-cards" className="space-y-3 sm:hidden">
              {history.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                  Belum ada catatan absensi.
                </div>
              ) : (
                history.map((row) => (
                  <article
                    key={row.id}
                    className="rounded-[10px] border border-border bg-card p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground tabular-nums">
                        {formatDateID(row.work_date)}
                      </p>
                      <StatusChip
                        label={row.late_minutes > 0 ? 'Terlambat' : 'Hadir'}
                        tone={row.late_minutes > 0 ? 'warning' : 'success'}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-secondary/60 p-2.5 text-xs">
                      <div>
                        <p className="text-muted-foreground">Masuk</p>
                        <p className="mt-0.5 font-medium text-foreground tabular-nums">
                          {formatTimeInTimezone(row.check_in_at, activeTimezone)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Pulang</p>
                        <p className="mt-0.5 font-medium text-foreground tabular-nums">
                          {formatTimeInTimezone(row.check_out_at, activeTimezone)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Keterlambatan</span>
                      <span className="font-medium text-foreground">
                        {row.late_minutes > 0 ? `${row.late_minutes} mnt` : '0 mnt'}
                      </span>
                    </div>
                  </article>
                ))
              )}
            </div>

            {/* Desktop table (>= 640px) */}
            <div className="hidden sm:block rounded-[10px] border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                      <th className="h-11 px-4">Tanggal</th>
                      <th className="h-11 px-4">Masuk</th>
                      <th className="h-11 px-4">Pulang</th>
                      <th className="h-11 px-4">Status</th>
                      <th className="h-11 px-4 text-right">Telat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {history.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          Belum ada catatan absensi.
                        </td>
                      </tr>
                    ) : (
                      history.map((row) => (
                        <tr key={row.id}>
                          <td className="px-4 py-3 font-medium tabular-nums">
                            {formatDateID(row.work_date)}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {formatTimeInTimezone(row.check_in_at, activeTimezone)}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {formatTimeInTimezone(row.check_out_at, activeTimezone)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusChip
                              label={row.late_minutes > 0 ? 'Terlambat' : 'Hadir'}
                              tone={row.late_minutes > 0 ? 'warning' : 'success'}
                            />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {row.late_minutes > 0 ? `${row.late_minutes} mnt` : '0 mnt'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
