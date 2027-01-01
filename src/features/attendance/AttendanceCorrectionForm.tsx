import * as React from 'react';
import { FileUploadField } from '@/components/common/FileUploadField';
import { TimePicker24h } from '@/components/common/TimePicker24h';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { validateDocumentFile } from '@/features/ess/essSchemas';
import {
  attendanceCorrectionSchema,
  buildCorrectionTimestampsWita,
} from '@/features/attendance/attendanceCorrectionSchemas';
import { getTimezoneShortLabel, getTodayInTimezoneISO } from '@/lib/geo';
import type { CorrectionType } from '@/types/domain';

interface AttendanceCorrectionFormProps {
  initialWorkDate?: string;
  initialType?: CorrectionType;
  initialReason?: string;
  submitLabel?: string;
  submitting: boolean;
  onSubmit: (input: {
    workDate: string;
    correctionType: CorrectionType;
    proposedCheckInAt: string | null;
    proposedCheckOutAt: string | null;
    reason: string;
    evidenceFile: File | null;
  }) => Promise<void>;
}

export function AttendanceCorrectionForm({
  initialWorkDate,
  initialType = 'missing_checkout',
  initialReason = '',
  submitLabel = 'Ajukan Koreksi Absensi',
  submitting,
  onSubmit,
}: AttendanceCorrectionFormProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(activeTimezone);
  const todayLocal = getTodayInTimezoneISO(activeTimezone);
  const [workDate, setWorkDate] = React.useState(initialWorkDate ?? todayLocal);

  React.useEffect(() => {
    if (initialWorkDate) {
      setWorkDate(initialWorkDate);
    }
  }, [initialWorkDate]);
  const [correctionType, setCorrectionType] = React.useState<CorrectionType>(initialType);

  React.useEffect(() => {
    setCorrectionType(initialType);
  }, [initialType]);
  const [checkInTime, setCheckInTime] = React.useState('08:00');
  const [checkOutTime, setCheckOutTime] = React.useState('17:00');
  const [overnight, setOvernight] = React.useState(false);
  const [reason, setReason] = React.useState(initialReason);
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const needsCheckIn =
    correctionType === 'missing_checkin' ||
    correctionType === 'incorrect_checkin' ||
    correctionType === 'both_times';
  const needsCheckOut =
    correctionType === 'missing_checkout' ||
    correctionType === 'incorrect_checkout' ||
    correctionType === 'both_times';

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (evidenceFile) {
      const fileErr = validateDocumentFile(evidenceFile);
      if (fileErr) {
        setErrorMsg(fileErr);
        return;
      }
    }

    const parsed = attendanceCorrectionSchema.safeParse({
      work_date: workDate,
      correction_type: correctionType,
      check_in_time: needsCheckIn ? checkInTime : '',
      check_out_time: needsCheckOut ? checkOutTime : '',
      is_overnight_checkout: overnight,
      reason,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Data koreksi absensi tidak valid.');
      return;
    }

    const ts = buildCorrectionTimestampsWita({
      workDate: parsed.data.work_date,
      checkInTime: parsed.data.check_in_time,
      checkOutTime: parsed.data.check_out_time,
      isOvernightCheckout: parsed.data.is_overnight_checkout,
      timeZone: activeTimezone,
    });

    try {
      await onSubmit({
        workDate: parsed.data.work_date,
        correctionType: parsed.data.correction_type,
        proposedCheckInAt: ts.proposedCheckInAt,
        proposedCheckOutAt: ts.proposedCheckOutAt,
        reason: parsed.data.reason,
        evidenceFile,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim koreksi absensi.');
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="corr-date" className="text-xs font-medium text-foreground">
            Tanggal Absensi ({tzLabel}) *
          </label>
          <Input
            id="corr-date"
            type="date"
            max={todayLocal}
            value={workDate}
            onChange={(e) => setWorkDate(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="corr-type" className="text-xs font-medium text-foreground">
            Jenis Koreksi *
          </label>
          <select
            id="corr-type"
            name="corr_type"
            value={correctionType}
            onChange={(e) => setCorrectionType(e.target.value as CorrectionType)}
            className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-[16px] md:text-sm text-foreground"
          >
            <option value="missing_checkout">Lupa Check-out</option>
            <option value="missing_checkin">Lupa Check-in</option>
            <option value="incorrect_checkin">Koreksi Jam Masuk</option>
            <option value="incorrect_checkout">Koreksi Jam Pulang</option>
            <option value="both_times">Koreksi Jam Masuk &amp; Pulang</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {needsCheckIn ? (
          <TimePicker24h
            id="corr-in-time"
            label={`Jam Masuk Usulan (${tzLabel}) *`}
            value={checkInTime}
            onChange={setCheckInTime}
          />
        ) : null}
        {needsCheckOut ? (
          <TimePicker24h
            id="corr-out-time"
            label={`Jam Pulang Usulan (${tzLabel}) *`}
            value={checkOutTime}
            onChange={setCheckOutTime}
          />
        ) : null}
      </div>

      {needsCheckOut ? (
        <label className="flex items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={overnight}
            onChange={(e) => setOvernight(e.target.checked)}
          />
          Jam pulang melewati tengah malam (shift malam / hari kalender berikutnya)
        </label>
      ) : null}

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="corr-reason" className="text-xs font-medium text-foreground">
            Alasan Koreksi (5–500 karakter) *
          </label>
          <span className="text-xs text-muted-foreground tabular-nums">{reason.length}/500</span>
        </div>
        <textarea
          id="corr-reason"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Jelaskan kendala absensi secara spesifik."
          className="w-full rounded-lg border border-input bg-card p-2.5 text-[16px] md:text-sm text-foreground"
        />
      </div>

      <FileUploadField
        id="corr-file"
        label="Bukti Pendukung (opsional)"
        file={evidenceFile}
        onFileChange={setEvidenceFile}
        disabled={submitting}
      />

      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? 'Mengirim…' : submitLabel}
      </Button>
    </form>
  );
}
