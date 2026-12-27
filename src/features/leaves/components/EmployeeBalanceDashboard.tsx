import { MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import { Input } from '@/components/ui/input';
import { formatAccrualMethodLabel } from '@/features/leaves/leavePolicyLabels';
import { getLeaveWorkingDays } from '@/features/leaves/leaveService';
import { formatDateID } from '@/lib/format';
import type {
  EmployeeLeavePolicyAssignment,
  LeaveBalanceSummary,
  LeaveRequest,
} from '@/types/domain';

interface EmployeeBalanceDashboardProps {
  balances: LeaveBalanceSummary[];
  assignments: EmployeeLeavePolicyAssignment[];
  leaves: LeaveRequest[];
  asOfDate: string;
  onAsOfDateChange: (nextDate: string) => void;
  loading: boolean;
  errorMsg: string | null;
}

export function EmployeeBalanceDashboard({
  balances,
  assignments,
  leaves,
  asOfDate,
  onAsOfDateChange,
  loading,
  errorMsg,
}: EmployeeBalanceDashboardProps) {
  const deductingBalances = balances.filter((b) => b.deducts_balance);
  const nonDeductingTypes = balances.filter((b) => !b.deducts_balance);

  const pendingRequests = leaves.filter((lv) => lv.status === 'pending');
  const pendingByTypeCode = new Map<string, { count: number; workingDays: number }>();
  for (const lv of pendingRequests) {
    const prev = pendingByTypeCode.get(lv.leave_type) ?? { count: 0, workingDays: 0 };
    pendingByTypeCode.set(lv.leave_type, {
      count: prev.count + 1,
      workingDays: prev.workingDays + getLeaveWorkingDays(lv.start_date, lv.end_date),
    });
  }

  const totalEntitlement = deductingBalances.reduce((s, b) => s + Number(b.total_credited || 0), 0);
  const totalAvailable = deductingBalances.reduce((s, b) => s + Number(b.available_balance || 0), 0);
  const totalUsed = deductingBalances.reduce((s, b) => s + Number(b.total_deducted || 0), 0);
  const totalExpired = deductingBalances.reduce((s, b) => s + Number(b.total_expired || 0), 0);
  const totalPendingDays = Array.from(pendingByTypeCode.values()).reduce(
    (s, p) => s + p.workingDays,
    0,
  );
  const earliestExpiry = deductingBalances
    .map((b) => b.next_expiry_date)
    .filter((d): d is string => Boolean(d))
    .sort()[0] ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Ringkasan Saldo Cuti</h2>
          <p className="text-xs text-muted-foreground">
            Saldo hanya dihitung untuk jenis cuti berkuota. Pengajuan menunggu persetujuan tidak
            memotong saldo sampai disetujui HR.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="balance-as-of" className="text-xs font-medium text-muted-foreground">
            Per tanggal:
          </label>
          <Input
            id="balance-as-of"
            type="date"
            value={asOfDate}
            onChange={(e) => onAsOfDateChange(e.target.value)}
            className="w-40"
          />
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : loading ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
          aria-busy="true"
          aria-label="Memuat ringkasan saldo cuti"
        >
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className={`h-24 animate-pulse rounded-[10px] border border-border bg-secondary/40 ${
                i === 4 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            />
          ))}
        </div>
      ) : deductingBalances.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-6 text-sm text-muted-foreground">
          Belum ada jenis cuti berkuota yang aktif atau tersedia untuk akun Anda.
        </div>
      ) : (
        <>
          <div
            data-testid="balance-kpi-grid"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
          >
            <MetricCard
              label="Total Hak / Kredit"
              value={`${totalEntitlement} hari`}
              helper="Hak tahunan & sisa dibawa"
            />
            <MetricCard
              label="Saldo Tersedia"
              value={`${totalAvailable} hari`}
              helper={totalAvailable === 0 ? 'Saldo saat ini 0 hari' : 'Siap diajukan'}
            />
            <MetricCard
              label="Total Terpakai"
              value={`${totalUsed} hari`}
              helper="Disetujui HR"
            />
            <MetricCard
              label="Pengajuan Menunggu"
              value={`${totalPendingDays} hari`}
              helper={`${pendingRequests.length} pengajuan (belum memotong)`}
            />
            <MetricCard
              className="col-span-2 sm:col-span-1"
              label="Saldo Kedaluwarsa"
              value={`${totalExpired} hari`}
              helper={
                earliestExpiry
                  ? `Masa berlaku terdekat: ${formatDateID(earliestExpiry)}`
                  : 'Tidak ada masa berlaku terdekat'
              }
            />
          </div>

          {/* Entitlement Details per Balance-Deducting Leave Type */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Rincian Hak &amp; Kebijakan per Jenis Cuti
            </h3>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {deductingBalances.map((bal) => {
                const assign = assignments.find(
                  (a) =>
                    a.leave_type_id === bal.leave_type_id &&
                    a.effective_from <= asOfDate &&
                    (!a.effective_to || a.effective_to >= asOfDate),
                );
                const pendingInfo = pendingByTypeCode.get(bal.leave_type_code);
                return (
                  <div
                    key={bal.leave_type_id}
                    className="rounded-[10px] border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-border pb-2.5">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {bal.leave_type_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {assign?.policy
                            ? `${assign.policy.name} (${assign.policy.policy_code} v${assign.policy.version})`
                            : 'Kebijakan belum ditugaskan'}
                        </p>
                      </div>
                      <StatusChip
                        label={`Tersedia: ${bal.available_balance} hari`}
                        tone={bal.available_balance > 0 ? 'success' : 'warning'}
                      />
                    </div>

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-muted-foreground">Periode Kebijakan</dt>
                        <dd className="font-medium text-foreground">
                          {assign
                            ? `${formatDateID(assign.effective_from)} – ${
                                assign.effective_to ? formatDateID(assign.effective_to) : '∞'
                              }`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Metode Akrual</dt>
                        <dd className="font-medium text-foreground">
                          {formatAccrualMethodLabel(assign?.policy?.accrual_method)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Kuota Tahunan</dt>
                        <dd className="font-medium text-foreground">
                          {assign?.policy?.annual_entitlement_days !== undefined
                            ? `${assign.policy.annual_entitlement_days} hari`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Akrual / Penambahan</dt>
                        <dd className="font-medium text-foreground">
                          {bal.gross_credited !== undefined ? `${bal.gross_credited} hari` : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Sisa Dibawa</dt>
                        <dd className="font-medium text-foreground">
                          {bal.carry_forward_credited !== undefined
                            ? `${bal.carry_forward_credited} hari`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Terpakai / Hangus</dt>
                        <dd className="font-medium text-foreground">
                          {bal.total_deducted} hari / {bal.total_expired} hari
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
                      <span>
                        {pendingInfo
                          ? `Menunggu: ${pendingInfo.count} (${pendingInfo.workingDays} hari kerja)`
                          : 'Tidak ada pengajuan menunggu'}
                      </span>
                      <span>
                        {bal.next_expiry_date
                          ? `Masa berlaku berakhir: ${formatDateID(bal.next_expiry_date)}`
                          : 'Tanpa batas masa berlaku terdekat'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {nonDeductingTypes.length > 0 ? (
        <div className="rounded-[10px] border border-border bg-secondary/20 px-4 py-3 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Jenis izin tanpa kuota saldo:</span>{' '}
          {nonDeductingTypes.map((t) => t.leave_type_name).join(', ')} (tidak memiliki batas saldo
          dan tidak memotong kuota cuti tahunan).
        </div>
      ) : null}
    </div>
  );
}
