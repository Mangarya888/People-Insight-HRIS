import * as React from 'react';
import { CalendarHeart, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  bulkUpsertCompanyHolidays,
  deleteCompanyHoliday,
  getIndonesiaHolidayPreset,
  getSingaporeHolidayPreset,
  upsertCompanyHoliday,
} from '@/features/workforce/companyHolidayService';
import { formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type { CompanyHoliday } from '@/types/domain';

interface CompanyHolidaysTabProps {
  holidays: CompanyHoliday[];
  defaultYear: number;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function CompanyHolidaysTab({
  holidays,
  defaultYear,
  loading,
  onRefresh,
}: CompanyHolidaysTabProps) {
  const [selectedYear, setSelectedYear] = React.useState<number>(defaultYear);
  const [busyAction, setBusyAction] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [formDate, setFormDate] = React.useState(`${defaultYear}-01-01`);
  const [formName, setFormName] = React.useState('');
  const [formActive, setFormActive] = React.useState(true);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<CompanyHoliday | null>(null);

  const yearOptions = React.useMemo(
    () => [defaultYear - 1, defaultYear, defaultYear + 1],
    [defaultYear],
  );

  const filteredHolidays = React.useMemo(
    () =>
      holidays.filter((h) => h.holiday_date.startsWith(`${selectedYear}-`)),
    [holidays, selectedYear],
  );

  const openCreateModal = () => {
    setEditingId(null);
    setFormDate(`${selectedYear}-01-01`);
    setFormName('');
    setFormActive(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (row: CompanyHoliday) => {
    setEditingId(row.id);
    setFormDate(row.holiday_date.slice(0, 10));
    setFormName(row.name);
    setFormActive(row.is_active);
    setFormError(null);
    setFormOpen(true);
  };

  const handleApplyPreset = async (country: 'ID' | 'SG') => {
    setErrorMsg(null);
    setToastMsg(null);
    setBusyAction(true);
    try {
      const items =
        country === 'ID'
          ? getIndonesiaHolidayPreset(selectedYear)
          : getSingaporeHolidayPreset(selectedYear);
      const count = await bulkUpsertCompanyHolidays(items);
      setToastMsg(
        `Preset Libur Nasional ${country === 'ID' ? 'Indonesia' : 'Singapura'} ${selectedYear} berhasil diterapkan (${count} tanggal, idempotent).`,
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menerapkan preset hari libur.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setToastMsg(null);
    const trimmed = formName.trim();
    if (!formDate) {
      setFormError('Tanggal hari libur wajib diisi.');
      return;
    }
    if (trimmed.length < 2 || trimmed.length > 120) {
      setFormError('Nama hari libur wajib 2–120 karakter.');
      return;
    }

    setBusyAction(true);
    try {
      await upsertCompanyHoliday({
        id: editingId,
        holidayDate: formDate,
        name: trimmed,
        isActive: formActive,
      });
      setFormOpen(false);
      setToastMsg(
        editingId
          ? `Hari libur "${trimmed}" berhasil diperbarui.`
          : `Hari libur "${trimmed}" berhasil ditambahkan.`,
      );
      await onRefresh();
    } catch (err) {
      setFormError(mapFriendlyError(err, 'Gagal menyimpan hari libur perusahaan.'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setErrorMsg(null);
    setToastMsg(null);
    setBusyAction(true);
    try {
      await deleteCompanyHoliday(deleteTarget.id);
      const name = deleteTarget.name;
      setDeleteTarget(null);
      setToastMsg(`Hari libur "${name}" berhasil dihapus.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menghapus hari libur perusahaan.'));
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-3 text-xs text-[var(--info-text)]">
        Hari libur aktif pada perusahaan ini otomatis dikecualikan dari pemotongan kuota cuti
        tahunan dan menonaktifkan peringatan <strong>Belum Hadir</strong> di Ringkasan SDM pada
        tanggal tersebut.
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            id="holiday-year-filter"
            name="holiday_year_filter"
            aria-label="Pilih tahun kalender hari libur"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-9 rounded-lg border border-input bg-card px-3 text-xs font-medium text-foreground"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                Tahun {y}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction}
            onClick={() => void handleApplyPreset('ID')}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Preset Libur Nasional Indonesia
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction}
            onClick={() => void handleApplyPreset('SG')}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Preset Singapura
          </Button>
        </div>

        <Button type="button" size="sm" disabled={busyAction} onClick={openCreateModal}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Tambah Hari Libur
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Tanggal</th>
              <th className="px-4 py-3">Nama Hari Libur</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat daftar hari libur perusahaan…
                </td>
              </tr>
            ) : filteredHolidays.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  <CalendarHeart className="mx-auto mb-2 h-6 w-6 opacity-50" aria-hidden="true" />
                  Belum ada hari libur terdaftar untuk tahun {selectedYear}. Gunakan tombol Preset
                  di atas untuk mengisi otomatis dalam 1 klik.
                </td>
              </tr>
            ) : (
              filteredHolidays.map((row) => (
                <tr key={row.id} className="hover:bg-secondary/20">
                  <td className="px-4 py-3 text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateID(row.holiday_date)}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">{row.name}</td>
                  <td className="px-4 py-3">
                    <StatusChip
                      label={row.is_active ? 'Aktif' : 'Nonaktif'}
                      tone={row.is_active ? 'success' : 'neutral'}
                      variant="subtle"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Ubah ${row.name}`}
                        disabled={busyAction}
                        onClick={() => openEditModal(row)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Hapus ${row.name}`}
                        disabled={busyAction}
                        onClick={() => setDeleteTarget(row)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--danger-text)]" aria-hidden="true" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={formOpen}
        onClose={() => {
          if (!busyAction) setFormOpen(false);
        }}
        title={editingId ? 'Ubah Hari Libur Perusahaan' : 'Tambah Hari Libur Perusahaan'}
        ariaLabel="Form hari libur perusahaan"
        size="md"
        closeButtonLabel="Tutup form hari libur"
        closeOnBackdrop={!busyAction}
        closeOnEscape={!busyAction}
        closeDisabled={busyAction}
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          {formError ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
            >
              {formError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="holiday-date-input" className="text-xs font-medium text-foreground">
              Tanggal Libur *
            </label>
            <Input
              id="holiday-date-input"
              type="date"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="holiday-name-input" className="text-xs font-medium text-foreground">
              Nama Hari Libur *
            </label>
            <Input
              id="holiday-name-input"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Contoh: Hari Kemerdekaan Republik Indonesia"
              maxLength={120}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={formActive}
              onChange={(e) => setFormActive(e.target.checked)}
            />
            Aktif (kecualikan dari hari kerja cuti &amp; status Belum Hadir)
          </label>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyAction}
              onClick={() => setFormOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={busyAction}>
              {busyAction ? 'Menyimpan…' : 'Simpan Hari Libur'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!busyAction) setDeleteTarget(null);
        }}
        title="Hapus Hari Libur?"
        ariaLabel="Konfirmasi hapus hari libur"
        size="sm"
        closeButtonLabel="Tutup konfirmasi hapus"
        closeOnBackdrop={!busyAction}
        closeOnEscape={!busyAction}
        closeDisabled={busyAction}
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Hapus <strong className="text-foreground">{deleteTarget.name}</strong> (
              {formatDateID(deleteTarget.holiday_date)}) dari kalender perusahaan?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busyAction}
                onClick={() => void handleConfirmDelete()}
              >
                {busyAction ? 'Menghapus…' : 'Ya, Hapus'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
