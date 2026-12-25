import * as React from 'react';
import { X } from 'lucide-react';
import { TimePicker24h } from '@/components/common/TimePicker24h';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { shiftSchema } from '@/features/workforce/workforceSchemas';
import { upsertShift } from '@/features/workforce/workforceService';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type { Shift } from '@/types/domain';

interface ShiftFormProps {
  initialShift: Shift | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ShiftForm({ initialShift, onClose, onSaved }: ShiftFormProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';

  const [code, setCode] = React.useState(initialShift?.code ?? '');
  const [name, setName] = React.useState(initialShift?.name ?? '');
  const [startTime, setStartTime] = React.useState(initialShift?.start_time.slice(0, 5) ?? '08:00');
  const [endTime, setEndTime] = React.useState(initialShift?.end_time.slice(0, 5) ?? '17:00');
  const [isOvernight, setIsOvernight] = React.useState(initialShift?.is_overnight ?? false);
  const [isFlexible, setIsFlexible] = React.useState(initialShift?.is_flexible ?? false);
  const [flexWindow, setFlexWindow] = React.useState(String(initialShift?.flex_window_minutes ?? 60));
  const [breakMinutes, setBreakMinutes] = React.useState(String(initialShift?.break_minutes ?? 60));
  const [breakIsPaid, setBreakIsPaid] = React.useState(initialShift?.break_is_paid ?? false);
  const [graceMinutes, setGraceMinutes] = React.useState(String(initialShift?.grace_minutes ?? 0));
  const [isActive, setIsActive] = React.useState(initialShift?.is_active ?? true);

  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const autoOvernight = endTime <= startTime || isOvernight;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsed = shiftSchema.safeParse({
      code,
      name,
      start_time: startTime,
      end_time: endTime,
      is_overnight: autoOvernight,
      is_flexible: isFlexible,
      flex_window_minutes: isFlexible ? Number(flexWindow) : 0,
      break_minutes: Number(breakMinutes),
      break_is_paid: breakIsPaid,
      grace_minutes: Number(graceMinutes),
      is_active: isActive,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Periksa konfigurasi shift.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertShift({
        id: initialShift?.id ?? null,
        ...parsed.data,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menyimpan shift.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={initialShift ? 'Ubah shift' : 'Tambah shift baru'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-semibold text-foreground">
            {initialShift ? `Ubah Shift (${initialShift.code})` : 'Tambah Shift Baru'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
            aria-label="Tutup form shift"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="sh-code" className="text-xs font-medium text-foreground">
                Kode Shift
              </label>
              <Input
                id="sh-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="mis. SH_MALAM"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="sh-name" className="text-xs font-medium text-foreground">
                Nama Shift
              </label>
              <Input
                id="sh-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="mis. Shift Malam"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TimePicker24h
              id="sh-start"
              label={`Jam Masuk (24 jam · ${activeTimezone})`}
              value={startTime}
              onChange={setStartTime}
            />
            <TimePicker24h
              id="sh-end"
              label={`Jam Pulang (24 jam · ${activeTimezone})`}
              value={endTime}
              onChange={setEndTime}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="sh-break" className="text-xs font-medium text-foreground">
                Istirahat (menit)
              </label>
              <Input
                id="sh-break"
                type="number"
                min={0}
                max={240}
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="sh-grace" className="text-xs font-medium text-foreground">
                Toleransi Telat (menit)
              </label>
              <Input
                id="sh-grace"
                type="number"
                min={0}
                max={120}
                value={graceMinutes}
                onChange={(e) => setGraceMinutes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="sh-flex-win" className="text-xs font-medium text-foreground">
                Jendela Fleksibel (mnt)
              </label>
              <Input
                id="sh-flex-win"
                type="number"
                min={0}
                max={240}
                disabled={!isFlexible}
                value={flexWindow}
                onChange={(e) => setFlexWindow(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={autoOvernight}
                onChange={(e) => setIsOvernight(e.target.checked)}
              />
              Shift Malam (Overnight)
            </label>
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={isFlexible}
                onChange={(e) => setIsFlexible(e.target.checked)}
              />
              Shift Fleksibel
            </label>
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={breakIsPaid}
                onChange={(e) => setBreakIsPaid(e.target.checked)}
              />
              Istirahat Dibayar (Paid Break)
            </label>
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Aktif
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Menyimpan…' : 'Simpan Shift'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
