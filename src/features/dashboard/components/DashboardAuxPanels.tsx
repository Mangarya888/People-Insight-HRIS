import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import type { GroupWorkforceHeadcountRow } from '@/features/analytics/analyticsService';
import { formatDateID, formatPercent } from '@/lib/format';
import type { LeaveRequest } from '@/types/domain';

export function GroupHeadcountTable({ rows }: { rows: GroupWorkforceHeadcountRow[] }) {
  if (rows.length <= 1) return null;

  return (
    <section
      aria-label="Ringkasan individu vs kontrak lintas perusahaan"
      className="rounded-[10px] border border-border bg-card overflow-hidden"
    >
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">
          Individu unik aktif vs total kontrak aktif (Grup)
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-secondary/50 text-muted-foreground">
              <th className="h-9 px-4 font-medium">Perusahaan</th>
              <th className="h-9 px-4 text-right font-medium">Individu Unik Aktif</th>
              <th className="h-9 px-4 text-right font-medium">Total Kontrak Aktif</th>
              <th className="h-9 px-4 text-right font-medium">Record Karyawan</th>
              <th className="h-9 px-4 text-right font-medium">Kontrak Rehire</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.company_id} className="hover:bg-secondary/40">
                <td className="px-4 py-2.5 font-medium text-foreground">
                  {row.company_code} · {row.company_name}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {row.unique_active_individuals}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {row.total_active_contracts}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {row.active_employee_records}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {row.rehire_contract_count}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function WeeklyTrendTableView({
  rows,
}: {
  rows: Array<{ minggu: string; hadir: number; terlambat: number; target: number }>;
}) {
  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-xs text-muted-foreground">
        Belum ada fakta kehadiran mingguan pada periode berjalan.
      </p>
    );
  }
  return (
    <table className="w-full text-left text-xs">
      <thead>
        <tr className="border-b border-border text-muted-foreground">
          <th className="py-2 font-medium">Minggu</th>
          <th className="py-2 text-right font-medium">Hadir</th>
          <th className="py-2 text-right font-medium">Terlambat</th>
          <th className="py-2 text-right font-medium">Target</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((row) => (
          <tr key={row.minggu}>
            <td className="py-2">{row.minggu}</td>
            <td className="py-2 text-right tabular-nums">{row.hadir}</td>
            <td className="py-2 text-right tabular-nums">{row.terlambat}</td>
            <td className="py-2 text-right tabular-nums">{row.target}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function StatusCompositionTableView({
  rows,
  total,
}: {
  rows: Array<{ name: string; value: number }>;
  total: number;
}) {
  if (rows.length === 0 || total === 0) {
    return (
      <p className="py-6 text-center text-xs text-muted-foreground">
        Belum ada distribusi status periode ini.
      </p>
    );
  }
  return (
    <table className="w-full text-left text-xs">
      <thead>
        <tr className="border-b border-border text-muted-foreground">
          <th className="py-2 font-medium">Status</th>
          <th className="py-2 text-right font-medium">Jumlah</th>
          <th className="py-2 text-right font-medium">Proporsi</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((entry) => (
          <tr key={entry.name}>
            <td className="py-2">{entry.name}</td>
            <td className="py-2 text-right tabular-nums">{entry.value}</td>
            <td className="py-2 text-right tabular-nums">{formatPercent(entry.value, total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PendingApprovalsSummaryPanel({
  pendingLeaves,
  pendingOvertimeCount,
  pendingCorrectionCount,
  overdueSlaCount,
}: {
  pendingLeaves: LeaveRequest[];
  pendingOvertimeCount: number;
  pendingCorrectionCount: number;
  overdueSlaCount: number;
}) {
  return (
    <section
      aria-label="Antrean persetujuan menunggu"
      className="rounded-[10px] border border-border bg-card p-4 md:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">Antrean Persetujuan Menunggu</h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            Cuti: {pendingLeaves.length} · Lembur: {pendingOvertimeCount} · Koreksi Absensi:{' '}
            {pendingCorrectionCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {overdueSlaCount > 0 ? (
            <Link
              to="/admin/approval-monitoring?tab=monitoring&overdue=1"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger-text)] hover:underline"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{overdueSlaCount} melewati SLA</span>
            </Link>
          ) : null}
          <Link
            to="/admin/leaves?status=pending"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <span>Lihat semua cuti</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <Link
          to="/admin/leaves?status=pending"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 font-medium text-foreground hover:bg-secondary"
        >
          <span>Izin &amp; Cuti</span>
          <span className="tabular-nums font-semibold text-primary">{pendingLeaves.length}</span>
        </Link>
        <Link
          to="/admin/overtime"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 font-medium text-foreground hover:bg-secondary"
        >
          <span>Lembur</span>
          <span className="tabular-nums font-semibold text-primary">{pendingOvertimeCount}</span>
        </Link>
        <Link
          to="/admin/attendance?tab=corrections"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 font-medium text-foreground hover:bg-secondary"
        >
          <span>Koreksi Absensi</span>
          <span className="tabular-nums font-semibold text-primary">
            {pendingCorrectionCount}
          </span>
        </Link>
        <Link
          to="/admin/approval-monitoring?tab=monitoring&status=pending"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 font-medium text-foreground hover:bg-secondary"
        >
          <span>Monitoring SLA</span>
          <ArrowUpRight className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
        </Link>
      </div>

      {pendingLeaves.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">
          Tidak ada pengajuan izin yang menunggu tinjauan saat ini.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {pendingLeaves.slice(0, 5).map((lv) => (
            <div
              key={lv.id}
              className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">
                  {lv.employee?.full_name ?? '—'}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums truncate">
                  {formatDateID(lv.start_date)} – {formatDateID(lv.end_date)} · {lv.reason}
                </p>
              </div>
              <StatusChip label="Menunggu" tone="warning" />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
