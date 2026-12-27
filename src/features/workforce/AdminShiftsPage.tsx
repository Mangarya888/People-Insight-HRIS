import * as React from 'react';
import { Pencil, Plus } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useActiveTimezone } from '@/features/auth/useActiveTimezone';
import { ShiftForm } from '@/features/workforce/ShiftForm';
import { workforcePolicySchema } from '@/features/workforce/workforceSchemas';
import { upsertWorkforcePolicy } from '@/features/workforce/workforceService';
import { getTimezoneShortLabel } from '@/lib/geo';
import type { Shift, WorkforcePolicy } from '@/types/domain';

interface AdminShiftsPageProps {
  shifts: Shift[];
  policies: WorkforcePolicy[];
  timeZone?: string;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function AdminShiftsPage({
  shifts,
  policies,
  timeZone,
  loading,
  onRefresh,
}: AdminShiftsPageProps) {
  const activeTimezone = useActiveTimezone(timeZone);
  const timezoneShortLabel = getTimezoneShortLabel(activeTimezone);
  const activePolicy = policies[0] ?? null;

  const [graceMins, setGraceMins] = React.useState(
    String(activePolicy?.default_grace_minutes ?? 0),
  );
  const [breakMins, setBreakMins] = React.useState(
    String(activePolicy?.default_break_minutes ?? 60),
  );
  const [breakPaid, setBreakPaid] = React.useState(activePolicy?.default_break_is_paid ?? false);
  const [allowFlex, setAllowFlex] = React.useState(activePolicy?.allow_flexible_shifts ?? true);
  const [flexWin, setFlexWin] = React.useState(
    String(activePolicy?.default_flex_window_minutes ?? 60),
  );
  const [maxDailyOt, setMaxDailyOt] = React.useState(
    String(activePolicy?.max_daily_overtime_minutes ?? 240),
  );
  const [maxWeeklyOt, setMaxWeeklyOt] = React.useState(
    String(activePolicy?.max_weekly_overtime_minutes ?? 1080),
  );
  const [allowSelfCorr, setAllowSelfCorr] = React.useState(
    activePolicy?.allow_self_correction ?? true,
  );
  const [corrWinDays, setCorrWinDays] = React.useState(
    String(activePolicy?.correction_window_days ?? 7),
  );
  const [policySaving, setPolicySaving] = React.useState(false);
  const [policyMsg, setPolicyMsg] = React.useState<string | null>(null);
  const [policyError, setPolicyError] = React.useState<string | null>(null);

  const [shiftModalOpen, setShiftModalOpen] = React.useState(false);
  const [editingShift, setEditingShift] = React.useState<Shift | null>(null);

  React.useEffect(() => {
    if (!activePolicy) return;
    setGraceMins(String(activePolicy.default_grace_minutes));
    setBreakMins(String(activePolicy.default_break_minutes));
    setBreakPaid(activePolicy.default_break_is_paid);
    setAllowFlex(activePolicy.allow_flexible_shifts);
    setFlexWin(String(activePolicy.default_flex_window_minutes));
    setMaxDailyOt(String(activePolicy.max_daily_overtime_minutes));
    setMaxWeeklyOt(String(activePolicy.max_weekly_overtime_minutes));
    setAllowSelfCorr(activePolicy.allow_self_correction);
    setCorrWinDays(String(activePolicy.correction_window_days));
  }, [activePolicy]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolicyError(null);
    setPolicyMsg(null);

    const parsed = workforcePolicySchema.safeParse({
      code: activePolicy?.code ?? 'default_company_policy',
      name: activePolicy?.name ?? 'Kebijakan Jam Kerja Standar Perusahaan',
      default_grace_minutes: Number(graceMins),
      default_break_minutes: Number(breakMins),
      default_break_is_paid: breakPaid,
      allow_flexible_shifts: allowFlex,
      default_flex_window_minutes: Number(flexWin),
      max_daily_overtime_minutes: Number(maxDailyOt),
      max_weekly_overtime_minutes: Number(maxWeeklyOt),
      allow_self_correction: allowSelfCorr,
      correction_window_days: Number(corrWinDays),
      is_active: true,
    });

    if (!parsed.success) {
      setPolicyError(parsed.error.issues[0]?.message ?? 'Pengaturan kebijakan tidak valid.');
      return;
    }

    setPolicySaving(true);
    try {
      await upsertWorkforcePolicy({
        id: activePolicy?.id ?? null,
        ...parsed.data,
      });
      setPolicyMsg('Kebijakan jam kerja perusahaan berhasil disimpan.');
      await onRefresh();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Gagal menyimpan kebijakan.');
    } finally {
      setPolicySaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Workforce Policy Config */}
      <form
        onSubmit={handleSavePolicy}
        className="rounded-xl border border-border bg-card p-5 space-y-4"
      >
        <div>
          <h3 className="text-base font-semibold text-foreground">Kebijakan Tenaga Kerja Perusahaan</h3>
          <p className="text-xs text-muted-foreground">
            Aturan default toleransi keterlambatan, istirahat, fleksibilitas, batas lembur, dan
            jendela koreksi absensi.
          </p>
        </div>

        {policyError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {policyError}
          </div>
        ) : null}
        {policyMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]"
          >
            {policyMsg}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="space-y-1">
            <label htmlFor="wp-grace" className="text-xs font-medium text-foreground">
              Toleransi Default (mnt)
            </label>
            <Input
              id="wp-grace"
              type="number"
              min={0}
              max={120}
              value={graceMins}
              onChange={(e) => setGraceMins(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wp-break" className="text-xs font-medium text-foreground">
              Istirahat Default (mnt)
            </label>
            <Input
              id="wp-break"
              type="number"
              min={0}
              max={240}
              value={breakMins}
              onChange={(e) => setBreakMins(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wp-flex" className="text-xs font-medium text-foreground">
              Jendela Fleksibel (mnt)
            </label>
            <Input
              id="wp-flex"
              type="number"
              min={0}
              max={240}
              value={flexWin}
              onChange={(e) => setFlexWin(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wp-ot-day" className="text-xs font-medium text-foreground">
              Maks Lembur/Hari (mnt)
            </label>
            <Input
              id="wp-ot-day"
              type="number"
              min={0}
              max={720}
              value={maxDailyOt}
              onChange={(e) => setMaxDailyOt(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wp-ot-week" className="text-xs font-medium text-foreground">
              Maks Lembur/Minggu (mnt)
            </label>
            <Input
              id="wp-ot-week"
              type="number"
              min={0}
              max={3600}
              value={maxWeeklyOt}
              onChange={(e) => setMaxWeeklyOt(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wp-corr" className="text-xs font-medium text-foreground">
              Batas Koreksi (hari)
            </label>
            <Input
              id="wp-corr"
              type="number"
              min={1}
              max={31}
              value={corrWinDays}
              onChange={(e) => setCorrWinDays(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={breakPaid}
                onChange={(e) => setBreakPaid(e.target.checked)}
              />
              Istirahat dibayar default
            </label>
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={allowFlex}
                onChange={(e) => setAllowFlex(e.target.checked)}
              />
              Izinkan shift fleksibel
            </label>
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={allowSelfCorr}
                onChange={(e) => setAllowSelfCorr(e.target.checked)}
              />
              Izinkan koreksi absensi mandiri
            </label>
          </div>
          <Button type="submit" size="sm" disabled={policySaving}>
            {policySaving ? 'Menyimpan…' : 'Simpan Kebijakan'}
          </Button>
        </div>
      </form>

      {/* Master Shifts */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">Daftar Master Shift</h3>
          <Button
            onClick={() => {
              setEditingShift(null);
              setShiftModalOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Tambah Shift
          </Button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Kode &amp; Nama</th>
                <th className="px-4 py-3">Jam ({timezoneShortLabel})</th>
                <th className="px-4 py-3">Karakteristik</th>
                <th className="px-4 py-3">Istirahat / Grace</th>
                <th className="px-4 py-3">Target Kerja</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    Memuat daftar shift…
                  </td>
                </tr>
              ) : shifts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada shift terdaftar. Tambahkan shift pagi, malam, atau fleksibel.
                  </td>
                </tr>
              ) : (
                shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">{s.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{s.code}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-foreground">
                      {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                    </td>
                    <td className="px-4 py-3 space-x-1">
                      {s.is_overnight ? <StatusChip label="Overnight" tone="info" /> : null}
                      {s.is_flexible ? (
                        <StatusChip label={`Fleksibel +${s.flex_window_minutes}m`} tone="warning" />
                      ) : null}
                      {!s.is_overnight && !s.is_flexible ? (
                        <span className="text-xs text-muted-foreground">Reguler</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {s.break_minutes}m ({s.break_is_paid ? 'Dibayar' : 'Tidak dibayar'}) · Grace{' '}
                      {s.grace_minutes}m
                    </td>
                    <td className="px-4 py-3 text-muted-foreground tabular-nums">
                      {s.expected_work_minutes} mnt
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip
                        label={s.is_active ? 'Aktif' : 'Nonaktif'}
                        tone={s.is_active ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingShift(s);
                          setShiftModalOpen(true);
                        }}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                        Ubah
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {shiftModalOpen ? (
        <ShiftForm
          initialShift={editingShift}
          onClose={() => setShiftModalOpen(false)}
          onSaved={onRefresh}
        />
      ) : null}
    </div>
  );
}
