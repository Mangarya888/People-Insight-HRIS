import * as React from 'react';
import { CalendarPlus, Plus, X } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { generateScheduleSchema, shiftTemplateSchema } from '@/features/workforce/workforceSchemas';
import {
  generateSchedulesFromTemplate,
  upsertShiftTemplate,
} from '@/features/workforce/workforceService';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type { Department, Employee, Shift, ShiftTemplate } from '@/types/domain';

interface ShiftTemplateManagerProps {
  templates: ShiftTemplate[];
  shifts: Shift[];
  employees: Employee[];
  departments: Department[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function ShiftTemplateManager({
  templates,
  shifts,
  employees,
  departments,
  loading,
  onRefresh,
}: ShiftTemplateManagerProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const activeShifts = React.useMemo(() => shifts.filter((s) => s.is_active), [shifts]);
  const activeEmployees = React.useMemo(() => employees.filter((e) => e.status === 'active'), [employees]);

  // Template create/edit modal
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ShiftTemplate | null>(null);
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [cycleDays, setCycleDays] = React.useState<7 | 14 | 28>(7);
  const [description, setDescription] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);
  const [slots, setSlots] = React.useState<
    Array<{ day_offset: number; shift_id: string | null; is_day_off: boolean }>
  >([]);

  // Generate schedules modal
  const [genTemplate, setGenTemplate] = React.useState<ShiftTemplate | null>(null);
  const [targetMode, setTargetMode] = React.useState<'employee' | 'department'>('employee');
  const [targetEmployeeId, setTargetEmployeeId] = React.useState('');
  const [targetDepartmentId, setTargetDepartmentId] = React.useState('');
  const [genStart, setGenStart] = React.useState('');
  const [genEnd, setGenEnd] = React.useState('');
  const [overwrite, setOverwrite] = React.useState(false);
  const [genNote, setGenNote] = React.useState('');

  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const buildDefaultSlots = React.useCallback(
    (days: 7 | 14 | 28) => {
      const firstShiftId = activeShifts[0]?.id ?? null;
      return Array.from({ length: days }, (_, idx) => {
        const isWeekend = idx % 7 === 5 || idx % 7 === 6 || !firstShiftId;
        return {
          day_offset: idx,
          shift_id: isWeekend ? null : firstShiftId,
          is_day_off: isWeekend,
        };
      });
    },
    [activeShifts],
  );

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setCycleDays(7);
    setDescription('');
    setIsActive(true);
    setSlots(buildDefaultSlots(7));
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEdit = (tpl: ShiftTemplate) => {
    setEditing(tpl);
    setCode(tpl.code);
    setName(tpl.name);
    setCycleDays(tpl.cycle_days);
    setDescription(tpl.description ?? '');
    setIsActive(tpl.is_active);
    const map = new Map((tpl.slots ?? []).map((s) => [s.day_offset, s]));
    setSlots(
      Array.from({ length: tpl.cycle_days }, (_, idx) => {
        const found = map.get(idx);
        return {
          day_offset: idx,
          shift_id: found?.is_day_off ? null : (found?.shift_id ?? activeShifts[0]?.id ?? null),
          is_day_off: found ? found.is_day_off : true,
        };
      }),
    );
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleCycleChange = (next: 7 | 14 | 28) => {
    setCycleDays(next);
    setSlots(buildDefaultSlots(next));
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setToastMsg(null);

    const parsed = shiftTemplateSchema.safeParse({
      code,
      name,
      cycle_days: cycleDays,
      description,
      is_active: isActive,
      slots,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Template shift tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertShiftTemplate({
        id: editing?.id ?? null,
        ...parsed.data,
      });
      setToastMsg(editing ? 'Template shift diperbarui.' : 'Template shift baru dibuat.');
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan template shift.');
    } finally {
      setSubmitting(false);
    }
  };

  const openGenerate = (tpl: ShiftTemplate) => {
    const today = getTodayInTimezoneISO(activeTimezone);
    setGenTemplate(tpl);
    setTargetMode('employee');
    setTargetEmployeeId(activeEmployees[0]?.id ?? '');
    setTargetDepartmentId(departments[0]?.id ?? '');
    setGenStart(today);
    setGenEnd(today);
    setOverwrite(false);
    setGenNote('');
    setErrorMsg(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genTemplate) return;
    setErrorMsg(null);
    setToastMsg(null);

    const parsed = generateScheduleSchema.safeParse({
      template_id: genTemplate.id,
      start_date: genStart,
      end_date: genEnd,
      employee_id: targetMode === 'employee' ? targetEmployeeId : '',
      department_id: targetMode === 'department' ? targetDepartmentId : '',
      overwrite,
      note: genNote,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Parameter generate jadwal tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await generateSchedulesFromTemplate(parsed.data);
      setToastMsg(
        `Jadwal diterapkan dari ${genTemplate.code}: ${res.applied} hari dibuat/diperbarui, ${res.skipped} dilewati.`,
      );
      setGenTemplate(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menerapkan template jadwal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Buat pola rotasi 7, 14, atau 28 hari dan terapkan massal ke karyawan atau seluruh
          departemen.
        </p>
        <Button onClick={openCreate} disabled={activeShifts.length === 0}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Buat Template Rotasi
        </Button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {loading ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            Memuat template rotasi…
          </div>
        ) : templates.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground lg:col-span-2">
            Belum ada template rotasi shift. Tambahkan minimal satu shift terlebih dahulu lalu buat
            template.
          </div>
        ) : (
          templates.map((tpl) => (
            <div key={tpl.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">{tpl.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {tpl.code} · Siklus {tpl.cycle_days} hari
                  </p>
                </div>
                <StatusChip
                  label={tpl.is_active ? 'Aktif' : 'Nonaktif'}
                  tone={tpl.is_active ? 'success' : 'neutral'}
                />
              </div>

              {tpl.description ? (
                <p className="text-xs text-muted-foreground">{tpl.description}</p>
              ) : null}

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(tpl.slots ?? [])
                  .slice()
                  .sort((a, b) => a.day_offset - b.day_offset)
                  .slice(0, 7)
                  .map((s) => (
                    <span
                      key={s.id}
                      className="rounded border border-border bg-secondary/40 px-2 py-0.5 text-foreground"
                    >
                      H{s.day_offset + 1}: {s.is_day_off ? 'Libur' : (s.shift?.code ?? 'Shift')}
                    </span>
                  ))}
                {(tpl.slots?.length ?? 0) > 7 ? (
                  <span className="text-muted-foreground">
                    +{(tpl.slots?.length ?? 0) - 7} hari lainnya
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                <Button variant="outline" size="sm" onClick={() => openEdit(tpl)}>
                  Ubah Template
                </Button>
                <Button size="sm" onClick={() => openGenerate(tpl)} disabled={!tpl.is_active}>
                  <CalendarPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Terapkan Jadwal
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Form template shift"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                {editing ? `Ubah Template (${editing.code})` : 'Buat Template Rotasi Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal template"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="tpl-code" className="text-xs font-medium text-foreground">
                    Kode Template
                  </label>
                  <Input id="tpl-code" value={code} onChange={(e) => setCode(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="tpl-name" className="text-xs font-medium text-foreground">
                    Nama Template
                  </label>
                  <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="tpl-cycle" className="text-xs font-medium text-foreground">
                    Siklus Rotasi
                  </label>
                  <select
                    id="tpl-cycle"
                    name="template_cycle_days"
                    value={cycleDays}
                    onChange={(e) => handleCycleChange(Number(e.target.value) as 7 | 14 | 28)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value={7}>7 Hari (Mingguan)</option>
                    <option value={14}>14 Hari (2 Minggu)</option>
                    <option value={28}>28 Hari (4 Minggu)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Konfigurasi Slot per Hari</p>
                <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-border p-3 sm:grid-cols-2">
                  {slots.map((slot, idx) => (
                    <div
                      key={slot.day_offset}
                      className="flex items-center justify-between gap-2 rounded border border-border bg-secondary/20 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-foreground">Hari ke-{slot.day_offset + 1}</span>
                      <select
                        id={`tpl-slot-day-${slot.day_offset + 1}`}
                        name={`template_slot_day_${slot.day_offset + 1}`}
                        aria-label={`Shift hari ke-${slot.day_offset + 1}`}
                        value={slot.is_day_off ? '__OFF__' : (slot.shift_id ?? '')}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSlots((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? val === '__OFF__'
                                  ? { ...item, is_day_off: true, shift_id: null }
                                  : { ...item, is_day_off: false, shift_id: val }
                                : item,
                            ),
                          );
                        }}
                        className="h-8 rounded border border-input bg-card px-2 text-xs text-foreground"
                      >
                        <option value="__OFF__">Hari Libur (Off)</option>
                        {activeShifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Menyimpan…' : 'Simpan Template'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {genTemplate ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Terapkan template jadwal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                Terapkan Jadwal: {genTemplate.name}
              </h2>
              <button
                type="button"
                onClick={() => setGenTemplate(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal terapkan jadwal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleGenerate} className="space-y-3">
              <div className="flex gap-4 text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={targetMode === 'employee'}
                    onChange={() => setTargetMode('employee')}
                  />
                  Per Karyawan
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={targetMode === 'department'}
                    onChange={() => setTargetMode('department')}
                  />
                  Seluruh Departemen
                </label>
              </div>

              {targetMode === 'employee' ? (
                <div className="space-y-1">
                  <label htmlFor="gen-emp" className="text-xs font-medium text-foreground">
                    Karyawan Target
                  </label>
                  <select
                    id="gen-emp"
                    name="generate_target_employee_id"
                    value={targetEmployeeId}
                    onChange={(e) => setTargetEmployeeId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.employee_code} · {emp.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor="gen-dept" className="text-xs font-medium text-foreground">
                    Departemen Target
                  </label>
                  <select
                    id="gen-dept"
                    name="generate_target_department_id"
                    value={targetDepartmentId}
                    onChange={(e) => setTargetDepartmentId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="gen-start" className="text-xs font-medium text-foreground">
                    Tanggal Mulai
                  </label>
                  <Input
                    id="gen-start"
                    type="date"
                    value={genStart}
                    onChange={(e) => setGenStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="gen-end" className="text-xs font-medium text-foreground">
                    Tanggal Selesai (maks 93 hr)
                  </label>
                  <Input
                    id="gen-end"
                    type="date"
                    value={genEnd}
                    onChange={(e) => setGenEnd(e.target.value)}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                />
                Timpa jadwal eksisting yang belum memiliki absensi
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Button type="button" variant="outline" onClick={() => setGenTemplate(null)}>
                  Batal
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Menerapkan…' : 'Generate Jadwal'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
