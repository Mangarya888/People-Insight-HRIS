import * as React from 'react';
import { Pencil, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { leaveTypeSchema } from '@/features/leaves/leavePolicySchemas';
import { upsertLeaveType } from '@/features/leaves/leaveTypeService';
import type { LeaveTypeConfig } from '@/types/domain';

interface LeaveTypesPanelProps {
  leaveTypes: LeaveTypeConfig[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function LeaveTypesPanel({ leaveTypes, loading, onRefresh }: LeaveTypesPanelProps) {
  const [search, setSearch] = React.useState('');
  const [filterKind, setFilterKind] = React.useState<'all' | 'system' | 'custom'>('all');
  const [filterActive, setFilterActive] = React.useState<'all' | 'active' | 'inactive'>('all');

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LeaveTypeConfig | null>(null);

  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [isPaid, setIsPaid] = React.useState(true);
  const [deductsBalance, setDeductsBalance] = React.useState(false);
  const [requiresEvidence, setRequiresEvidence] = React.useState(false);
  const [evidenceAfterDays, setEvidenceAfterDays] = React.useState('');
  const [maxDays, setMaxDays] = React.useState('30');
  const [isActive, setIsActive] = React.useState(true);

  const [formError, setFormError] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return leaveTypes.filter((lt) => {
      if (filterKind === 'system' && !lt.is_system) return false;
      if (filterKind === 'custom' && lt.is_system) return false;
      if (filterActive === 'active' && !lt.is_active) return false;
      if (filterActive === 'inactive' && lt.is_active) return false;
      if (!q) return true;
      return lt.code.toLowerCase().includes(q) || lt.name.toLowerCase().includes(q);
    });
  }, [leaveTypes, search, filterKind, filterActive]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setDescription('');
    setIsPaid(true);
    setDeductsBalance(false);
    setRequiresEvidence(false);
    setEvidenceAfterDays('');
    setMaxDays('30');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (lt: LeaveTypeConfig) => {
    setEditing(lt);
    setCode(lt.code);
    setName(lt.name);
    setDescription(lt.description ?? '');
    setIsPaid(lt.is_paid);
    setDeductsBalance(lt.deducts_balance);
    setRequiresEvidence(lt.requires_evidence);
    setEvidenceAfterDays(lt.evidence_required_after_days ? String(lt.evidence_required_after_days) : '');
    setMaxDays(String(lt.max_days_per_request));
    setIsActive(lt.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setToastMsg(null);

    const parsed = leaveTypeSchema.safeParse({
      code: editing?.is_system ? editing.code : code,
      name,
      description,
      is_paid: isPaid,
      deducts_balance: deductsBalance,
      requires_evidence: requiresEvidence,
      evidence_required_after_days: evidenceAfterDays.trim() === '' ? null : Number(evidenceAfterDays),
      max_days_per_request: Number(maxDays),
      is_active: isActive,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Data jenis izin tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertLeaveType({
        id: editing?.id ?? null,
        ...parsed.data,
      });
      setToastMsg(editing ? 'Jenis izin berhasil diperbarui.' : 'Jenis izin baru berhasil ditambahkan.');
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jenis izin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode atau nama…"
              className="pl-9"
              aria-label="Cari jenis izin"
            />
          </div>
          <select
            id="leave-types-kind-filter"
            name="leave_types_kind_filter"
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value as 'all' | 'system' | 'custom')}
            aria-label="Filter tipe jenis izin"
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">Semua Tipe</option>
            <option value="system">Sistem</option>
            <option value="custom">Kustom</option>
          </select>
          <select
            id="leave-types-active-filter"
            name="leave_types_active_filter"
            value={filterActive}
            onChange={(e) => setFilterActive(e.target.value as 'all' | 'active' | 'inactive')}
            aria-label="Filter status aktif"
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </div>

        <Button onClick={openCreate}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Tambah Jenis Izin
        </Button>
      </div>

      {toastMsg ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-sm text-[var(--success-text)]"
        >
          {toastMsg}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Kode</th>
              <th className="px-4 py-3">Nama</th>
              <th className="px-4 py-3">Tipe</th>
              <th className="px-4 py-3">Berbayar</th>
              <th className="px-4 py-3">Potong Saldo</th>
              <th className="px-4 py-3">Syarat Bukti</th>
              <th className="px-4 py-3">Maks Hari</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat konfigurasi jenis izin…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                  Tidak ada jenis izin yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              filtered.map((lt) => (
                <tr key={lt.id} className="hover:bg-secondary/20">
                  <td className="px-4 py-3 font-mono text-xs text-foreground">{lt.code}</td>
                  <td className="px-4 py-3 font-medium text-foreground">{lt.name}</td>
                  <td className="px-4 py-3">
                    <StatusChip
                      label={lt.is_system ? 'Sistem' : 'Kustom'}
                      tone={lt.is_system ? 'info' : 'neutral'}
                    />
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{lt.is_paid ? 'Ya' : 'Tidak'}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {lt.deducts_balance ? 'Ya' : 'Tidak'}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {lt.requires_evidence
                      ? 'Wajib'
                      : lt.evidence_required_after_days
                        ? `>= ${lt.evidence_required_after_days} hari`
                        : 'Opsional'}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{lt.max_days_per_request} hr</td>
                  <td className="px-4 py-3">
                    <StatusChip
                      label={lt.is_active ? 'Aktif' : 'Nonaktif'}
                      tone={lt.is_active ? 'success' : 'neutral'}
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="outline" size="sm" onClick={() => openEdit(lt)}>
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

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Ubah jenis izin' : 'Tambah jenis izin'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                {editing ? `Ubah Jenis Izin (${editing.code})` : 'Tambah Jenis Izin Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal jenis izin"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editing?.is_system ? (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Jenis izin sistem tidak dapat dihapus atau diubah kodenya. Perubahan `is_paid` atau
                  `deducts_balance` akan ditolak server jika sudah direferensikan.
                </span>
              </div>
            ) : null}

            {formError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="lt-code" className="text-xs font-medium text-foreground">
                    Kode (snake_case)
                  </label>
                  <Input
                    id="lt-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    disabled={Boolean(editing?.is_system)}
                    placeholder="mis. study_leave"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="lt-name" className="text-xs font-medium text-foreground">
                    Nama Jenis Izin
                  </label>
                  <Input
                    id="lt-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="mis. Cuti Belajar"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="lt-desc" className="text-xs font-medium text-foreground">
                  Deskripsi (opsional)
                </label>
                <Input
                  id="lt-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="lt-max-days" className="text-xs font-medium text-foreground">
                    Maksimal Hari / Pengajuan (1–30)
                  </label>
                  <Input
                    id="lt-max-days"
                    type="number"
                    min={1}
                    max={30}
                    value={maxDays}
                    onChange={(e) => setMaxDays(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="lt-ev-after" className="text-xs font-medium text-foreground">
                    Wajib Bukti Setelah N Hari (opsional)
                  </label>
                  <Input
                    id="lt-ev-after"
                    type="number"
                    min={1}
                    max={30}
                    value={evidenceAfterDays}
                    onChange={(e) => setEvidenceAfterDays(e.target.value)}
                    placeholder="Kosongkan jika tidak ada"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={isPaid}
                    onChange={(e) => setIsPaid(e.target.checked)}
                  />
                  Berbayar (Paid)
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={deductsBalance}
                    onChange={(e) => setDeductsBalance(e.target.checked)}
                  />
                  Potong Saldo Cuti
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={requiresEvidence}
                    onChange={(e) => setRequiresEvidence(e.target.checked)}
                  />
                  Selalu Wajib Bukti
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
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Menyimpan…' : 'Simpan Jenis Izin'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
