import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { overtimePolicySchema } from '@/features/overtime/overtimeSchemas';
import { upsertOvertimePolicy } from '@/features/overtime/overtimeService';
import type { OvertimePolicy, OvertimeRoundingMode } from '@/types/domain';

interface OvertimePolicyPanelProps {
  policies: OvertimePolicy[];
  onRefresh: () => Promise<void>;
}

export function OvertimePolicyPanel({ policies, onRefresh }: OvertimePolicyPanelProps) {
  const active = policies[0] ?? null;

  const [roundingMins, setRoundingMins] = React.useState<1 | 15 | 30>(
    active?.rounding_minutes ?? 15,
  );
  const [roundingMode, setRoundingMode] = React.useState<OvertimeRoundingMode>(
    active?.rounding_mode ?? 'floor',
  );
  const [minOt, setMinOt] = React.useState(String(active?.min_overtime_minutes ?? 30));
  const [divisor, setDivisor] = React.useState(String(active?.salary_basis_divisor ?? 173));
  const [wdFirst, setWdFirst] = React.useState(String(active?.weekday_first_hour_multiplier ?? 1.5));
  const [wdNext, setWdNext] = React.useState(String(active?.weekday_subsequent_multiplier ?? 2.0));
  const [holFirst, setHolFirst] = React.useState(String(active?.holiday_first_hour_multiplier ?? 2.0));
  const [holNext, setHolNext] = React.useState(String(active?.holiday_subsequent_multiplier ?? 3.0));
  const [maxDaily, setMaxDaily] = React.useState(String(active?.max_daily_minutes ?? 240));
  const [maxWeekly, setMaxWeekly] = React.useState(String(active?.max_weekly_minutes ?? 1080));

  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!active) return;
    setRoundingMins(active.rounding_minutes);
    setRoundingMode(active.rounding_mode);
    setMinOt(String(active.min_overtime_minutes));
    setDivisor(String(active.salary_basis_divisor));
    setWdFirst(String(active.weekday_first_hour_multiplier));
    setWdNext(String(active.weekday_subsequent_multiplier));
    setHolFirst(String(active.holiday_first_hour_multiplier));
    setHolNext(String(active.holiday_subsequent_multiplier));
    setMaxDaily(String(active.max_daily_minutes));
    setMaxWeekly(String(active.max_weekly_minutes));
  }, [active]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = overtimePolicySchema.safeParse({
      code: active?.code ?? 'default_overtime_policy',
      name: active?.name ?? 'Kebijakan Lembur Standar',
      rounding_minutes: roundingMins,
      rounding_mode: roundingMode,
      min_overtime_minutes: Number(minOt),
      salary_basis_divisor: Number(divisor),
      weekday_first_hour_multiplier: Number(wdFirst),
      weekday_subsequent_multiplier: Number(wdNext),
      holiday_first_hour_multiplier: Number(holFirst),
      holiday_subsequent_multiplier: Number(holNext),
      max_daily_minutes: Number(maxDaily),
      max_weekly_minutes: Number(maxWeekly),
      is_active: true,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Konfigurasi lembur tidak valid.');
      return;
    }

    setSaving(true);
    try {
      await upsertOvertimePolicy({
        id: active?.id ?? null,
        ...parsed.data,
      });
      setSuccessMsg('Kebijakan perhitungan lembur berhasil disimpan.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan kebijakan lembur.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-border bg-card p-5 space-y-4"
    >
      <div>
        <h3 className="text-base font-semibold text-foreground">Konfigurasi Tarif &amp; Aturan Lembur</h3>
        <p className="text-xs text-muted-foreground">
          Semua nilai lembur dihitung dalam bilangan bulat IDR oleh server PostgreSQL berdasarkan
          durasi absensi terverifikasi dan parameter kebijakan di bawah.
        </p>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}
      {successMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
        >
          {successMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1">
          <label htmlFor="ot-round-min" className="text-xs font-medium text-foreground">
            Pembulatan (menit)
          </label>
          <select
            id="ot-round-min"
            name="ot_round_min"
            value={roundingMins}
            onChange={(e) => setRoundingMins(Number(e.target.value) as 1 | 15 | 30)}
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value={1}>1 menit</option>
            <option value={15}>15 menit</option>
            <option value={30}>30 menit</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-round-mode" className="text-xs font-medium text-foreground">
            Mode Pembulatan
          </label>
          <select
            id="ot-round-mode"
            name="ot_round_mode"
            value={roundingMode}
            onChange={(e) => setRoundingMode(e.target.value as OvertimeRoundingMode)}
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="floor">floor (ke bawah)</option>
            <option value="nearest">nearest (terdekat)</option>
            <option value="ceil">ceil (ke atas)</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-min-dur" className="text-xs font-medium text-foreground">
            Minimal Lembur (mnt)
          </label>
          <Input id="ot-min-dur" type="number" min={0} max={240} value={minOt} onChange={(e) => setMinOt(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-divisor" className="text-xs font-medium text-foreground">
            Pembagi Upah/Jam
          </label>
          <Input id="ot-divisor" type="number" min={1} max={500} value={divisor} onChange={(e) => setDivisor(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-max-day" className="text-xs font-medium text-foreground">
            Maks Harian (mnt)
          </label>
          <Input id="ot-max-day" type="number" min={30} max={720} value={maxDaily} onChange={(e) => setMaxDaily(e.target.value)} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1">
          <label htmlFor="ot-wd-1" className="text-xs font-medium text-foreground">
            Hari Kerja Jam ke-1 (x)
          </label>
          <Input id="ot-wd-1" type="number" step="0.1" min={1} max={10} value={wdFirst} onChange={(e) => setWdFirst(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-wd-2" className="text-xs font-medium text-foreground">
            Hari Kerja Jam ke-2+ (x)
          </label>
          <Input id="ot-wd-2" type="number" step="0.1" min={1} max={10} value={wdNext} onChange={(e) => setWdNext(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-hol-1" className="text-xs font-medium text-foreground">
            Hari Libur Jam ke-1 (x)
          </label>
          <Input id="ot-hol-1" type="number" step="0.1" min={1} max={10} value={holFirst} onChange={(e) => setHolFirst(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-hol-2" className="text-xs font-medium text-foreground">
            Hari Libur Jam ke-2+ (x)
          </label>
          <Input id="ot-hol-2" type="number" step="0.1" min={1} max={10} value={holNext} onChange={(e) => setHolNext(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="ot-max-week" className="text-xs font-medium text-foreground">
            Maks Mingguan (mnt)
          </label>
          <Input id="ot-max-week" type="number" min={30} max={3600} value={maxWeekly} onChange={(e) => setMaxWeekly(e.target.value)} />
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? 'Menyimpan…' : 'Simpan Kebijakan Lembur'}
        </Button>
      </div>
    </form>
  );
}
