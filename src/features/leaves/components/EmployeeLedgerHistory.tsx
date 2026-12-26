import * as React from 'react';
import { Search } from 'lucide-react';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDateID } from '@/lib/format';
import type { LeaveBalanceLedgerEntry, LeaveTypeConfig, LedgerEntryType } from '@/types/domain';

interface EmployeeLedgerHistoryProps {
  entries: LeaveBalanceLedgerEntry[];
  leaveTypes: LeaveTypeConfig[];
  loading: boolean;
  errorMsg: string | null;
}

const ENTRY_TYPE_LABELS: Record<LedgerEntryType, { label: string; tone: StatusTone }> = {
  opening_balance: { label: 'Saldo Awal', tone: 'info' },
  entitlement_grant: { label: 'Kuota Tahunan', tone: 'success' },
  periodic_accrual: { label: 'Accrual Bulanan', tone: 'success' },
  approved_deduction: { label: 'Potongan Cuti', tone: 'danger' },
  reversal: { label: 'Pemulihan (Reversal)', tone: 'info' },
  hr_adjustment: { label: 'Penyesuaian HR', tone: 'warning' },
  carry_forward: { label: 'Carry-Forward Masuk', tone: 'success' },
  carry_forward_out: { label: 'Carry-Forward Keluar', tone: 'neutral' },
  expiry: { label: 'Kedaluwarsa', tone: 'neutral' },
};

const PAGE_SIZE = 10;

export function EmployeeLedgerHistory({
  entries,
  leaveTypes,
  loading,
  errorMsg,
}: EmployeeLedgerHistoryProps) {
  const [search, setSearch] = React.useState('');
  const [leaveTypeFilter, setLeaveTypeFilter] = React.useState('');
  const [entryTypeFilter, setEntryTypeFilter] = React.useState('');
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');
  const [page, setPage] = React.useState(1);

  const typeNameById = React.useMemo(
    () => new Map(leaveTypes.map((lt) => [lt.id, lt.name])),
    [leaveTypes],
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((row) => {
      if (leaveTypeFilter && row.leave_type_id !== leaveTypeFilter) return false;
      if (entryTypeFilter && row.entry_type !== entryTypeFilter) return false;
      if (fromDate && row.effective_date < fromDate) return false;
      if (toDate && row.effective_date > toDate) return false;
      if (!q) return true;
      return (
        (row.note ?? '').toLowerCase().includes(q) ||
        (row.period_key ?? '').toLowerCase().includes(q) ||
        row.entry_type.toLowerCase().includes(q)
      );
    });
  }, [entries, search, leaveTypeFilter, entryTypeFilter, fromDate, toDate]);

  React.useEffect(() => {
    setPage(1);
  }, [search, leaveTypeFilter, entryTypeFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-60">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari catatan atau periode…"
            className="pl-9"
            aria-label="Cari transaksi saldo"
          />
        </div>
        <select
          id="ledger-leave-type-filter"
          name="ledger_leave_type_filter"
          value={leaveTypeFilter}
          onChange={(e) => setLeaveTypeFilter(e.target.value)}
          aria-label="Filter jenis cuti transaksi"
          className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
        >
          <option value="">Semua Jenis Cuti</option>
          {leaveTypes.map((lt) => (
            <option key={lt.id} value={lt.id}>
              {lt.name}
            </option>
          ))}
        </select>
        <select
          id="ledger-entry-type-filter"
          name="ledger_entry_type_filter"
          value={entryTypeFilter}
          onChange={(e) => setEntryTypeFilter(e.target.value)}
          aria-label="Filter tipe transaksi"
          className="h-9 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
        >
          <option value="">Semua Tipe Transaksi</option>
          {(Object.keys(ENTRY_TYPE_LABELS) as LedgerEntryType[]).map((et) => (
            <option key={et} value={et}>
              {ENTRY_TYPE_LABELS[et].label}
            </option>
          ))}
        </select>
        <Input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="Tanggal mulai transaksi"
          className="w-36"
        />
        <Input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="Tanggal akhir transaksi"
          className="w-36"
        />
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Tanggal Efektif</th>
              <th className="px-4 py-3">Jenis Cuti</th>
              <th className="px-4 py-3">Tipe Transaksi</th>
              <th className="px-4 py-3">Jumlah</th>
              <th className="px-4 py-3">Referensi / Kedaluwarsa</th>
              <th className="px-4 py-3">Keterangan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat riwayat transaksi saldo…
                </td>
              </tr>
            ) : pagedRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  Tidak ada transaksi saldo yang sesuai dengan filter.
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => {
                const meta = ENTRY_TYPE_LABELS[row.entry_type];
                return (
                  <tr key={row.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateID(row.effective_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {typeNameById.get(row.leave_type_id) ?? row.leave_type_id}
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip label={meta.label} tone={meta.tone} />
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold tabular-nums ${
                        row.delta_days > 0
                          ? 'text-[var(--success-text)]'
                          : 'text-[var(--danger-text)]'
                      }`}
                    >
                      {row.delta_days > 0 ? `+${row.delta_days}` : row.delta_days} hr
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <div>{row.period_key ?? (row.leave_request_id ? 'Pengajuan Cuti' : '—')}</div>
                      {row.expires_at ? <div>Exp: {formatDateID(row.expires_at)}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{row.note ?? '—'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > PAGE_SIZE ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Halaman {page} dari {totalPages} ({filtered.length} transaksi)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              Sebelumnya
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
