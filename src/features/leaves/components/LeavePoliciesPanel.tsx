import * as React from 'react';
import { Eye, GitBranchPlus, Plus, X } from 'lucide-react';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { leavePolicySchema } from '@/features/leaves/leavePolicySchemas';
import { upsertLeavePolicy } from '@/features/leaves/leavePolicyService';
import { formatDateID } from '@/lib/format';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  AccrualMethod,
  Department,
  EmploymentType,
  LeavePolicy,
  LeaveTypeConfig,
  RoundingMode,
} from '@/types/domain';

interface LeavePoliciesPanelProps {
  policies: LeavePolicy[];
  leaveTypes: LeaveTypeConfig[];
  departments: Department[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

function getPolicyLifecycleStatus(
  pol: LeavePolicy,
  timeZone = 'Asia/Makassar',
): { label: string; tone: StatusTone } {
  const today = getTodayInTimezoneISO(timeZone);
  if (!pol.is_active) return { label: 'Nonaktif / Historis', tone: 'neutral' };
  if (pol.effective_from > today) return { label: 'Terjadwal', tone: 'info' };
  if (pol.effective_to && pol.effective_to < today) return { label: 'Kedaluwarsa', tone: 'warning' };
  return { label: 'Berlaku Saat Ini', tone: 'success' };
}

export function LeavePoliciesPanel({
  policies,
  leaveTypes,
  departments,
  loading,
  onRefresh,
}: LeavePoliciesPanelProps) {
  const { companies, activeCompanyId } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const [selectedDetail, setSelectedDetail] = React.useState<LeavePolicy | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [sourcePolicy, setSourcePolicy] = React.useState<LeavePolicy | null>(null);

  const [policyCode, setPolicyCode] = React.useState('');
  const [leaveTypeId, setLeaveTypeId] = React.useState('');
  const [name, setName] = React.useState('');
  const [effectiveFrom, setEffectiveFrom] = React.useState('');
  const [effectiveTo, setEffectiveTo] = React.useState('');
  const [entitlementDays, setEntitlementDays] = React.useState('10');
  const [accrualMethod, setAccrualMethod] = React.useState<AccrualMethod>('monthly_pro_rata');
  const [cutoffDay, setCutoffDay] = React.useState('15');
  const [requireMonthEnd, setRequireMonthEnd] = React.useState(true);
  const [roundingMode, setRoundingMode] = React.useState<RoundingMode>('half_up_2dp');
  const [allowCarryForward, setAllowCarryForward] = React.useState(false);
  const [maxCarryForward, setMaxCarryForward] = React.useState('0');
  const [expiryMonths, setExpiryMonths] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);

  const [empTypes, setEmpTypes] = React.useState<EmploymentType[]>(['permanent']);
  const [minTenure, setMinTenure] = React.useState('0');
  const [deptId, setDeptId] = React.useState('');

  const [formError, setFormError] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const openCreate = () => {
    setSourcePolicy(null);
    setPolicyCode('');
    setLeaveTypeId(leaveTypes.find((lt) => lt.deducts_balance)?.id ?? leaveTypes[0]?.id ?? '');
    setName('');
    setEffectiveFrom('2026-01-01');
    setEffectiveTo('');
    setEntitlementDays('10');
    setAccrualMethod('monthly_pro_rata');
    setCutoffDay('15');
    setRequireMonthEnd(true);
    setRoundingMode('half_up_2dp');
    setAllowCarryForward(false);
    setMaxCarryForward('0');
    setExpiryMonths('');
    setIsActive(true);
    setEmpTypes(['permanent']);
    setMinTenure('0');
    setDeptId('');
    setFormError(null);
    setModalOpen(true);
  };

  const openNewVersion = (pol: LeavePolicy) => {
    setSourcePolicy(pol);
    setPolicyCode(pol.policy_code);
    setLeaveTypeId(pol.leave_type_id);
    setName(pol.name);
    setEffectiveFrom(pol.effective_from);
    setEffectiveTo(pol.effective_to ?? '');
    setEntitlementDays(String(pol.annual_entitlement_days));
    setAccrualMethod(pol.accrual_method);
    setCutoffDay(String(pol.proration_cutoff_day));
    setRequireMonthEnd(pol.require_full_month_end);
    setRoundingMode(pol.rounding_mode);
    setAllowCarryForward(pol.allow_carry_forward);
    setMaxCarryForward(String(pol.max_carry_forward_days));
    setExpiryMonths(pol.carry_forward_expiry_months ? String(pol.carry_forward_expiry_months) : '');
    setIsActive(pol.is_active);
    const firstElig = pol.eligibilities?.[0];
    setEmpTypes(firstElig?.employment_types ?? ['permanent']);
    setMinTenure(String(firstElig?.min_tenure_months ?? 0));
    setDeptId(firstElig?.department_id ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const toggleEmpType = (t: EmploymentType) => {
    setEmpTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setToastMsg(null);

    const parsed = leavePolicySchema.safeParse({
      policy_code: policyCode,
      leave_type_id: leaveTypeId,
      name,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      annual_entitlement_days: Number(entitlementDays),
      accrual_method: accrualMethod,
      proration_cutoff_day: Number(cutoffDay),
      require_full_month_end: requireMonthEnd,
      rounding_mode: roundingMode,
      allow_carry_forward: allowCarryForward,
      max_carry_forward_days: allowCarryForward ? Number(maxCarryForward) : 0,
      carry_forward_expiry_months:
        allowCarryForward && expiryMonths.trim() !== '' ? Number(expiryMonths) : null,
      is_active: isActive,
      eligibilities: [
        {
          employment_types: empTypes,
          min_tenure_months: Number(minTenure),
          department_id: deptId,
        },
      ],
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Data kebijakan tidak valid.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await upsertLeavePolicy({
        id: sourcePolicy?.id ?? null,
        ...parsed.data,
      });
      setToastMsg(
        sourcePolicy
          ? `Kebijakan ${res.policy_code} v${res.version} berhasil disimpan (versi historis tetap terjaga).`
          : `Kebijakan ${res.policy_code} v${res.version} berhasil dibuat.`,
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan kebijakan cuti.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Kebijakan yang sudah dipakai pada penugasan atau saldo otomatis membuat versi baru agar
          riwayat historis tetap utuh.
        </p>
        <Button onClick={openCreate}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Buat Kebijakan Baru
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
              <th className="px-4 py-3">Kode & Versi</th>
              <th className="px-4 py-3">Nama Kebijakan</th>
              <th className="px-4 py-3">Jenis Cuti</th>
              <th className="px-4 py-3">Kuota / Accrual</th>
              <th className="px-4 py-3">Masa Berlaku</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat daftar kebijakan cuti…
                </td>
              </tr>
            ) : policies.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                  Belum ada kebijakan cuti terdaftar.
                </td>
              </tr>
            ) : (
              policies.map((pol) => {
                const st = getPolicyLifecycleStatus(pol, activeTimezone);
                return (
                  <tr key={pol.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3 font-mono text-xs text-foreground">
                      {pol.policy_code} <span className="font-semibold">v{pol.version}</span>
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">{pol.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {pol.leave_type?.name ?? pol.leave_type_id}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {pol.annual_entitlement_days} hr · {pol.accrual_method}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateID(pol.effective_from)} –{' '}
                      {pol.effective_to ? formatDateID(pol.effective_to) : 'Seterusnya'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip label={st.label} tone={st.tone} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <Button variant="outline" size="sm" onClick={() => setSelectedDetail(pol)}>
                        <Eye className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                        Detail
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => openNewVersion(pol)}>
                        <GitBranchPlus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                        Versi Baru
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedDetail ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail kebijakan cuti"
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
        >
          <div className="h-full w-full max-w-md overflow-y-auto bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">{selectedDetail.name}</h3>
                <p className="font-mono text-xs text-muted-foreground">
                  {selectedDetail.policy_code} · v{selectedDetail.version}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup detail kebijakan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Kuota Tahunan</dt>
                <dd className="font-medium text-foreground">
                  {selectedDetail.annual_entitlement_days} hari
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Metode Accrual</dt>
                <dd className="font-medium text-foreground">{selectedDetail.accrual_method}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pembulatan</dt>
                <dd className="font-medium text-foreground">{selectedDetail.rounding_mode}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Carry-Forward</dt>
                <dd className="font-medium text-foreground">
                  {selectedDetail.allow_carry_forward
                    ? `Maks ${selectedDetail.max_carry_forward_days} hr (${selectedDetail.carry_forward_expiry_months ?? 12} bln)`
                    : 'Tidak diizinkan'}
                </dd>
              </div>
            </dl>
            <div className="border-t border-border pt-3 space-y-2">
              <p className="text-xs font-semibold text-foreground">Aturan Kelayakan</p>
              {(selectedDetail.eligibilities ?? []).map((el) => (
                <div key={el.id} className="rounded-lg border border-border bg-secondary/30 p-2.5 text-xs">
                  <p>Status: {el.employment_types.join(', ')}</p>
                  <p>Masa kerja minimal: {el.min_tenure_months} bulan</p>
                  <p>Departemen: {el.department?.name ?? 'Semua departemen'}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={sourcePolicy ? 'Buat versi kebijakan baru' : 'Buat kebijakan cuti baru'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                {sourcePolicy
                  ? `Perbarui / Buat Versi Baru (${sourcePolicy.policy_code})`
                  : 'Buat Kebijakan Cuti Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                aria-label="Tutup modal kebijakan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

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
                  <label htmlFor="pol-code" className="text-xs font-medium text-foreground">
                    Kode Kebijakan
                  </label>
                  <Input
                    id="pol-code"
                    value={policyCode}
                    onChange={(e) => setPolicyCode(e.target.value)}
                    disabled={Boolean(sourcePolicy)}
                    placeholder="mis. annual_perm_std"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-lt" className="text-xs font-medium text-foreground">
                    Jenis Cuti
                  </label>
                  <select
                    id="pol-lt"
                    name="pol_lt"
                    value={leaveTypeId}
                    onChange={(e) => setLeaveTypeId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={lt.id}>
                        {lt.name} ({lt.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-1">
                  <label htmlFor="pol-name" className="text-xs font-medium text-foreground">
                    Nama Kebijakan
                  </label>
                  <Input id="pol-name" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-from" className="text-xs font-medium text-foreground">
                    Berlaku Dari
                  </label>
                  <Input
                    id="pol-from"
                    type="date"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-to" className="text-xs font-medium text-foreground">
                    Berlaku Sampai (opsional)
                  </label>
                  <Input
                    id="pol-to"
                    type="date"
                    value={effectiveTo}
                    onChange={(e) => setEffectiveTo(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="pol-entitlement" className="text-xs font-medium text-foreground">
                    Kuota Tahunan (hari)
                  </label>
                  <Input
                    id="pol-entitlement"
                    type="number"
                    step="0.5"
                    min="0"
                    value={entitlementDays}
                    onChange={(e) => setEntitlementDays(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-accrual" className="text-xs font-medium text-foreground">
                    Metode Accrual
                  </label>
                  <select
                    id="pol-accrual"
                    name="pol_accrual"
                    value={accrualMethod}
                    onChange={(e) => setAccrualMethod(e.target.value as AccrualMethod)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="monthly_pro_rata">monthly_pro_rata</option>
                    <option value="upfront_annual">upfront_annual</option>
                    <option value="none">none</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-rounding" className="text-xs font-medium text-foreground">
                    Pembulatan
                  </label>
                  <select
                    id="pol-rounding"
                    name="pol_rounding"
                    value={roundingMode}
                    onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                    className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="half_up_2dp">half_up_2dp</option>
                    <option value="half_day_floor">half_day_floor</option>
                    <option value="half_day_nearest">half_day_nearest</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="pol-cutoff" className="text-xs font-medium text-foreground">
                    Cutoff Prorata (tgl 1–28)
                  </label>
                  <Input
                    id="pol-cutoff"
                    type="number"
                    min={1}
                    max={28}
                    value={cutoffDay}
                    onChange={(e) => setCutoffDay(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-cf-max" className="text-xs font-medium text-foreground">
                    Maks Carry-Forward (hari)
                  </label>
                  <Input
                    id="pol-cf-max"
                    type="number"
                    step="0.5"
                    min="0"
                    disabled={!allowCarryForward}
                    value={maxCarryForward}
                    onChange={(e) => setMaxCarryForward(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="pol-cf-exp" className="text-xs font-medium text-foreground">
                    Kedaluwarsa CF (1–12 bln)
                  </label>
                  <Input
                    id="pol-cf-exp"
                    type="number"
                    min={1}
                    max={12}
                    disabled={!allowCarryForward}
                    value={expiryMonths}
                    onChange={(e) => setExpiryMonths(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={requireMonthEnd}
                    onChange={(e) => setRequireMonthEnd(e.target.checked)}
                  />
                  Wajib aktif hingga akhir bulan
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={allowCarryForward}
                    onChange={(e) => setAllowCarryForward(e.target.checked)}
                  />
                  Izinkan Carry-Forward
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

              <div className="rounded-lg border border-border bg-secondary/20 p-3 space-y-2">
                <p className="text-xs font-semibold text-foreground">Aturan Kelayakan</p>
                <div className="flex flex-wrap gap-3 text-xs">
                  {(['permanent', 'contract', 'intern'] as EmploymentType[]).map((t) => (
                    <label key={t} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={empTypes.includes(t)}
                        onChange={() => toggleEmpType(t)}
                      />
                      {t}
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="pol-tenure" className="text-xs font-medium text-foreground">
                      Masa Kerja Minimal (bulan)
                    </label>
                    <Input
                      id="pol-tenure"
                      type="number"
                      min={0}
                      value={minTenure}
                      onChange={(e) => setMinTenure(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="pol-dept" className="text-xs font-medium text-foreground">
                      Departemen (opsional)
                    </label>
                    <select
                      id="pol-dept"
                      name="pol_dept"
                      value={deptId}
                      onChange={(e) => setDeptId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="">Semua Departemen</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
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
                  {submitting ? 'Menyimpan…' : 'Simpan Kebijakan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
