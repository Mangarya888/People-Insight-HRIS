import * as React from 'react';
import {
  Building2,
  CheckCircle2,
  Info,
  Layers,
  Lock,
  Pencil,
  Plus,
  Power,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  CUSTOM_PAYROLL_PRESETS,
  formatCalcModeLabel,
  formatCategoryLabel,
  getCustomPayrollHighAmountThreshold,
  isCustomAssignmentPeriodLocked,
  monthInputToPeriodStart,
  sanitizeCustomPayrollAmountInput,
  validateCustomPayrollAmount,
  type CustomPayrollComponentPreset,
} from '@/features/payroll/components/payrollHelpers';
import * as payrollService from '@/features/payroll/payrollService';
import { formatCurrency, formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  BulkAssignCustomComponentResult,
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  PayrollComponentCalcMode,
  PayrollComponentCategory,
  PayrollComponentDefinition,
  PayrollPeriod,
} from '@/types/domain';

interface CustomPayrollComponentsTabProps {
  definitions: PayrollComponentDefinition[];
  assignments: EmployeeCustomPayrollComponent[];
  periods?: PayrollPeriod[];
  employees: Employee[];
  departments: Department[];
  activeCurrency: string;
  activeTimezone?: string;
  onReload: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

interface PendingBulkAssignPayload {
  componentDefinitionId: string;
  componentName: string;
  departmentId: string | null;
  employeeIds: string[] | null;
  targetSummary: string;
  amount: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  targetPeriodStart: string | null;
  note: string | null;
}

export function CustomPayrollComponentsTab({
  definitions,
  assignments,
  periods = [],
  employees,
  departments,
  activeCurrency,
  activeTimezone = 'Asia/Makassar',
  onReload,
  onError,
  onToast,
}: CustomPayrollComponentsTabProps) {
  const activeEmployees = React.useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );
  const activeDefinitions = React.useMemo(
    () => definitions.filter((d) => d.is_active),
    [definitions],
  );
  const activeDepartments = React.useMemo(
    () => departments.filter((d) => d.is_active),
    [departments],
  );

  // Section 1: Catalog Add/Edit Modal state
  const [defModalOpen, setDefModalOpen] = React.useState(false);
  const [editingDefId, setEditingDefId] = React.useState<string | null>(null);
  const [defCode, setDefCode] = React.useState('');
  const [defName, setDefName] = React.useState('');
  const [defCategory, setDefCategory] = React.useState<PayrollComponentCategory>('earning');
  const [defCalcMode, setDefCalcMode] = React.useState<PayrollComponentCalcMode>('fixed');
  const [defIsTaxable, setDefIsTaxable] = React.useState(true);
  const [defIsBpjsBasis, setDefIsBpjsBasis] = React.useState(false);
  const [defIsActive, setDefIsActive] = React.useState(true);
  const [savingDef, setSavingDef] = React.useState(false);
  const [togglingDefId, setTogglingDefId] = React.useState<string | null>(null);

  // Section 2: Bulk Assign state
  const [bulkDefId, setBulkDefId] = React.useState('');
  const [targetMode, setTargetMode] = React.useState<'department' | 'employees'>(
    activeDepartments.length > 0 ? 'department' : 'employees',
  );
  const [bulkDepartmentId, setBulkDepartmentId] = React.useState('');
  const [selectedEmpIds, setSelectedEmpIds] = React.useState<Set<string>>(() => new Set());
  const [empSearch, setEmpSearch] = React.useState('');
  const [bulkAmount, setBulkAmount] = React.useState('');
  const [bulkAmountError, setBulkAmountError] = React.useState<string | null>(null);
  const [pendingHighAmountConfirm, setPendingHighAmountConfirm] =
    React.useState<PendingBulkAssignPayload | null>(null);
  const [bulkMonth, setBulkMonth] = React.useState(() =>
    getTodayInTimezoneISO(activeTimezone).slice(0, 7),
  );
  const [bulkEffFrom, setBulkEffFrom] = React.useState(
    () => `${getTodayInTimezoneISO(activeTimezone).slice(0, 7)}-01`,
  );
  const [bulkEffTo, setBulkEffTo] = React.useState('');
  const [bulkNote, setBulkNote] = React.useState('');
  const [submittingBulk, setSubmittingBulk] = React.useState(false);
  const [bulkResult, setBulkResult] = React.useState<BulkAssignCustomComponentResult | null>(null);

  // Section 3: Assignments filter & delete modal state
  const [assignSearch, setAssignSearch] = React.useState('');
  const [assignCatFilter, setAssignCatFilter] = React.useState<'all' | PayrollComponentCategory>(
    'all',
  );
  const [deleteTarget, setDeleteTarget] = React.useState<EmployeeCustomPayrollComponent | null>(
    null,
  );
  const [deleting, setDeleting] = React.useState(false);

  const selectedBulkDef = React.useMemo(
    () => activeDefinitions.find((d) => d.id === bulkDefId) ?? null,
    [activeDefinitions, bulkDefId],
  );

  React.useEffect(() => {
    if (bulkDefId && !activeDefinitions.some((d) => d.id === bulkDefId)) {
      setBulkDefId('');
    }
  }, [activeDefinitions, bulkDefId]);

  React.useEffect(() => {
    if (bulkDepartmentId && !activeDepartments.some((d) => d.id === bulkDepartmentId)) {
      setBulkDepartmentId('');
    }
  }, [activeDepartments, bulkDepartmentId]);

  const deptEmployeeCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const emp of activeEmployees) {
      map.set(emp.department_id, (map.get(emp.department_id) ?? 0) + 1);
    }
    return map;
  }, [activeEmployees]);

  const filteredBulkEmployees = React.useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return activeEmployees;
    return activeEmployees.filter(
      (e) =>
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        (e.department?.name ?? '').toLowerCase().includes(q),
    );
  }, [activeEmployees, empSearch]);

  const filteredAssignments = React.useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return assignments.filter((a) => {
      const cat = a.component_definition?.category;
      if (assignCatFilter !== 'all' && cat !== assignCatFilter) return false;
      if (!q) return true;
      const empName = (a.employee?.full_name ?? '').toLowerCase();
      const empCode = (a.employee?.employee_code ?? '').toLowerCase();
      const compName = (a.component_definition?.name ?? '').toLowerCase();
      const compCode = (a.component_definition?.code ?? '').toLowerCase();
      const noteText = (a.note ?? '').toLowerCase();
      return (
        empName.includes(q) ||
        empCode.includes(q) ||
        compName.includes(q) ||
        compCode.includes(q) ||
        noteText.includes(q)
      );
    });
  }, [assignments, assignSearch, assignCatFilter]);

  const openCreateDefModal = () => {
    setEditingDefId(null);
    setDefCode('');
    setDefName('');
    setDefCategory('earning');
    setDefCalcMode('fixed');
    setDefIsTaxable(true);
    setDefIsBpjsBasis(false);
    setDefIsActive(true);
    onError(null);
    setDefModalOpen(true);
  };

  const openEditDefModal = (def: PayrollComponentDefinition) => {
    setEditingDefId(def.id);
    setDefCode(def.code);
    setDefName(def.name);
    setDefCategory(def.category);
    setDefCalcMode(def.calc_mode);
    setDefIsTaxable(def.is_taxable);
    setDefIsBpjsBasis(def.is_bpjs_basis);
    setDefIsActive(def.is_active);
    onError(null);
    setDefModalOpen(true);
  };

  const applyPreset = (preset: CustomPayrollComponentPreset) => {
    setDefCode(preset.code);
    setDefName(preset.name);
    setDefCategory(preset.category);
    setDefCalcMode(preset.calcMode);
    setDefIsTaxable(preset.isTaxable);
    setDefIsBpjsBasis(preset.isBpjsBasis);
  };

  const handleCategoryChange = (nextCategory: PayrollComponentCategory) => {
    setDefCategory(nextCategory);
    if (nextCategory === 'deduction') {
      setDefIsTaxable(false);
      setDefIsBpjsBasis(false);
    }
  };

  const handleSaveDefinition = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    onToast(null);

    const normalizedCode = defCode.trim().toUpperCase();
    const normalizedName = defName.trim();
    if (!/^[A-Z0-9_-]{2,40}$/.test(normalizedCode)) {
      onError(
        'Kode komponen harus 2–40 karakter huruf kapital, angka, garis bawah (_), atau tanda hubung (-).',
      );
      return;
    }
    if (normalizedName.length < 2 || normalizedName.length > 120) {
      onError('Nama komponen harus 2–120 karakter.');
      return;
    }

    setSavingDef(true);
    try {
      const saved = await payrollService.upsertPayrollComponentDefinition({
        id: editingDefId,
        code: normalizedCode,
        name: normalizedName,
        category: defCategory,
        calcMode: defCalcMode,
        isTaxable: defCategory === 'earning' ? defIsTaxable : false,
        isBpjsBasis: defCategory === 'earning' ? defIsBpjsBasis : false,
        isActive: defIsActive,
      });
      setDefModalOpen(false);
      onToast(
        editingDefId
          ? `Komponen "${saved.name}" berhasil diperbarui.`
          : `Komponen "${saved.name}" berhasil ditambahkan ke katalog perusahaan.`,
      );
      await onReload();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menyimpan definisi komponen kustom.'));
    } finally {
      setSavingDef(false);
    }
  };

  const handleToggleDefinition = async (def: PayrollComponentDefinition) => {
    onError(null);
    onToast(null);
    setTogglingDefId(def.id);
    try {
      const nextState = !def.is_active;
      await payrollService.togglePayrollComponentDefinition(def.id, nextState);
      onToast(
        `Komponen "${def.name}" berhasil ${nextState ? 'diaktifkan' : 'dinonaktifkan'}.`,
      );
      await onReload();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal mengubah status komponen kustom.'));
    } finally {
      setTogglingDefId(null);
    }
  };

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) {
        next.delete(empId);
      } else {
        next.add(empId);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      for (const emp of filteredBulkEmployees) {
        next.add(emp.id);
      }
      return next;
    });
  };

  const handleResetSelection = () => {
    setSelectedEmpIds(new Set());
  };

  const executeBulkAssign = async (payload: PendingBulkAssignPayload) => {
    setSubmittingBulk(true);
    try {
      const res = await payrollService.bulkAssignCustomPayrollComponent({
        componentDefinitionId: payload.componentDefinitionId,
        departmentId: payload.departmentId,
        employeeIds: payload.employeeIds,
        amount: payload.amount,
        effectiveFrom: payload.effectiveFrom,
        effectiveTo: payload.effectiveTo,
        targetPeriodStart: payload.targetPeriodStart,
        note: payload.note,
      });
      setPendingHighAmountConfirm(null);
      setBulkResult(res);
      onToast(
        `Komponen "${payload.componentName}" diterapkan — Ditambahkan: ${res.assigned}, Diperbarui: ${res.updated}, Dilewati: ${res.skipped}.`,
      );
      await onReload();
    } catch (err) {
      setPendingHighAmountConfirm(null);
      onError(mapFriendlyError(err, 'Gagal menerapkan komponen kustom secara massal.'));
    } finally {
      setSubmittingBulk(false);
    }
  };

  const handleBulkAmountChange = (rawValue: string) => {
    setBulkResult(null);
    const sanitized = sanitizeCustomPayrollAmountInput(rawValue, bulkAmount);
    setBulkAmount(sanitized.display);
    if (sanitized.error) {
      setBulkAmountError(sanitized.error);
      return;
    }
    if (sanitized.display.trim() === '') {
      setBulkAmountError(null);
      return;
    }
    const checked = validateCustomPayrollAmount(sanitized.display, activeCurrency);
    setBulkAmountError(checked.error);
  };

  const handleBulkAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    onToast(null);
    setBulkResult(null);

    if (!selectedBulkDef) {
      onError('Pilih komponen kustom aktif terlebih dahulu.');
      return;
    }

    if (targetMode === 'department' && !bulkDepartmentId) {
      onError('Pilih departemen target terlebih dahulu.');
      return;
    }
    if (targetMode === 'employees' && selectedEmpIds.size === 0) {
      onError('Pilih minimal satu karyawan target.');
      return;
    }

    const parsedAmount = validateCustomPayrollAmount(bulkAmount, activeCurrency);
    if (parsedAmount.error) {
      setBulkAmountError(parsedAmount.error);
      onError(parsedAmount.error);
      return;
    }
    setBulkAmountError(null);

    let effectiveFrom: string | null = null;
    let effectiveTo: string | null = null;
    let targetPeriodStart: string | null = null;

    if (selectedBulkDef.calc_mode === 'one_time') {
      targetPeriodStart = monthInputToPeriodStart(bulkMonth);
      if (!targetPeriodStart) {
        onError('Pilih bulan periode yang valid (format YYYY-MM).');
        return;
      }
    } else {
      if (!bulkEffFrom) {
        onError('Tanggal mulai berlaku wajib diisi untuk komponen rutin.');
        return;
      }
      if (bulkEffTo && bulkEffTo < bulkEffFrom) {
        onError('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai berlaku.');
        return;
      }
      effectiveFrom = bulkEffFrom;
      effectiveTo = bulkEffTo || null;
    }

    const targetDept = activeDepartments.find((d) => d.id === bulkDepartmentId);
    const payload: PendingBulkAssignPayload = {
      componentDefinitionId: selectedBulkDef.id,
      componentName: selectedBulkDef.name,
      departmentId: targetMode === 'department' ? bulkDepartmentId : null,
      employeeIds: targetMode === 'employees' ? Array.from(selectedEmpIds) : null,
      targetSummary:
        targetMode === 'department'
          ? `Departemen ${targetDept?.name ?? 'terpilih'}`
          : `${selectedEmpIds.size} karyawan terpilih`,
      amount: parsedAmount.value,
      effectiveFrom,
      effectiveTo,
      targetPeriodStart,
      note: bulkNote.trim() || null,
    };

    if (parsedAmount.requiresHighAmountConfirm) {
      setPendingHighAmountConfirm(payload);
      return;
    }

    await executeBulkAssign(payload);
  };

  const handleConfirmDeleteAssignment = async () => {
    if (!deleteTarget) return;
    onError(null);
    onToast(null);
    setDeleting(true);
    try {
      await payrollService.deleteEmployeeCustomPayrollComponent(deleteTarget.id);
      setDeleteTarget(null);
      onToast('Penugasan komponen kustom berhasil dihapus.');
      await onReload();
    } catch (err) {
      onError(mapFriendlyError(err, 'Gagal menghapus penugasan komponen kustom.'));
    } finally {
      setDeleting(false);
    }
  };

  const resolvedPeriodStartPreview = monthInputToPeriodStart(bulkMonth);

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Buat katalog tunjangan &amp; potongan kustom perusahaan (tetap, per kehadiran, atau
          insidental 1 bulan), lalu terapkan massal per departemen atau pilihan karyawan dalam 1
          aksi. Potongan kustom dicatat terpisah sehingga tidak menimpa{' '}
          {activeCurrency === 'IDR' ? 'PPh 21 TER & BPJS' : 'potongan statutory'}.
        </p>
      </div>

      {/* Section 1: Katalog Komponen Perusahaan */}
      <section className="rounded-[10px] border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
              Katalog Komponen Perusahaan ({definitions.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Definisi komponen pendapatan dan potongan kustom aktif untuk perhitungan payroll.
            </p>
          </div>
          <Button size="sm" onClick={openCreateDefModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah Komponen
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                <th className="h-11 px-4">Komponen</th>
                <th className="h-11 px-4">Kategori</th>
                <th className="h-11 px-4">Mode Hitung</th>
                <th className="h-11 px-4">Pajak &amp; Basis BPJS</th>
                <th className="h-11 px-4">Status</th>
                <th className="h-11 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {definitions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Belum ada komponen kustom. Klik <strong>Tambah Komponen</strong> dan gunakan
                    Preset Cepat 1-Klik untuk memulai.
                  </td>
                </tr>
              ) : (
                definitions.map((def) => (
                  <tr key={def.id} className={!def.is_active ? 'opacity-65' : undefined}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{def.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{def.code}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip
                        label={formatCategoryLabel(def.category)}
                        tone={def.category === 'earning' ? 'success' : 'danger'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip
                        label={formatCalcModeLabel(def.calc_mode)}
                        tone={def.calc_mode === 'one_time' ? 'warning' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {def.category === 'earning' ? (
                          <>
                            <StatusChip
                              label={def.is_taxable ? 'Objek PPh 21' : 'Non-Pajak'}
                              tone={def.is_taxable ? 'info' : 'neutral'}
                            />
                            {def.is_bpjs_basis ? (
                              <StatusChip label="Basis BPJS" tone="info" />
                            ) : null}
                          </>
                        ) : (
                          <StatusChip label="Non-Pajak" tone="neutral" />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusChip
                        label={def.is_active ? 'Aktif' : 'Nonaktif'}
                        tone={def.is_active ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDefModal(def)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={togglingDefId === def.id}
                          onClick={() => void handleToggleDefinition(def)}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          {def.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Terapkan Massal ke Karyawan */}
      <section className="rounded-[10px] border border-border bg-card p-5 space-y-4">
        <div className="border-b border-border pb-3">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" aria-hidden="true" />
            Terapkan Massal ke Karyawan
          </h2>
          <p className="text-xs text-muted-foreground">
            Tugaskan komponen aktif ke satu departemen sekaligus atau beberapa karyawan terpilih
            dalam satu transaksi.
          </p>
        </div>

        <form onSubmit={handleBulkAssign} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="bulk-custom-comp" className="text-xs font-medium text-foreground">
                Komponen kustom aktif
              </label>
              <select
                id="bulk-custom-comp"
                name="bulk_custom_comp"
                value={bulkDefId}
                onChange={(e) => {
                  setBulkDefId(e.target.value);
                  setBulkResult(null);
                }}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="">
                  {activeDefinitions.length === 0
                    ? 'Belum ada komponen aktif'
                    : '-- Pilih komponen kustom --'}
                </option>
                {activeDefinitions.map((def) => (
                  <option key={def.id} value={def.id}>
                    {def.name} ({def.code} · {formatCategoryLabel(def.category)} ·{' '}
                    {formatCalcModeLabel(def.calc_mode)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="bulk-custom-amount" className="text-xs font-medium text-foreground">
                Nominal komponen ({activeCurrency})
                {selectedBulkDef?.calc_mode === 'per_attendance' ? ' / hari hadir' : ''}
              </label>
              <Input
                id="bulk-custom-amount"
                name="bulk_custom_amount"
                type="text"
                inputMode="numeric"
                placeholder="mis. 500.000"
                className="tabular-nums"
                aria-invalid={Boolean(bulkAmountError)}
                aria-describedby={bulkAmountError ? 'bulk-custom-amount-error' : undefined}
                value={bulkAmount}
                onChange={(e) => handleBulkAmountChange(e.target.value)}
              />
              {bulkAmountError ? (
                <p
                  id="bulk-custom-amount-error"
                  role="alert"
                  className="text-xs text-[var(--danger-text)]"
                >
                  {bulkAmountError}
                </p>
              ) : null}
            </div>
          </div>

          {/* Adaptive Period Fields */}
          {selectedBulkDef?.calc_mode === 'one_time' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="bulk-custom-period-month"
                  className="text-xs font-medium text-foreground"
                >
                  Bulan periode (insidental 1 bulan)
                </label>
                <Input
                  id="bulk-custom-period-month"
                  name="bulk_custom_period_month"
                  type="month"
                  value={bulkMonth}
                  onChange={(e) => setBulkMonth(e.target.value)}
                />
                {resolvedPeriodStartPreview ? (
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    Otomatis disimpan sebagai awal periode: <strong>{resolvedPeriodStartPreview}</strong>
                  </p>
                ) : null}
              </div>
              <div className="space-y-1">
                <label htmlFor="bulk-custom-note" className="text-xs font-medium text-foreground">
                  Catatan (opsional)
                </label>
                <Input
                  id="bulk-custom-note"
                  name="bulk_custom_note"
                  placeholder="mis. Cicilan kasbon 1/2 atau Bonus Q3"
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="bulk-custom-eff-from"
                  className="text-xs font-medium text-foreground"
                >
                  Berlaku mulai
                </label>
                <Input
                  id="bulk-custom-eff-from"
                  name="bulk_custom_eff_from"
                  type="date"
                  value={bulkEffFrom}
                  onChange={(e) => setBulkEffFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="bulk-custom-eff-to"
                  className="text-xs font-medium text-foreground"
                >
                  Berlaku sampai (opsional)
                </label>
                <Input
                  id="bulk-custom-eff-to"
                  name="bulk_custom_eff_to"
                  type="date"
                  value={bulkEffTo}
                  onChange={(e) => setBulkEffTo(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="bulk-custom-note" className="text-xs font-medium text-foreground">
                  Catatan (opsional)
                </label>
                <Input
                  id="bulk-custom-note"
                  name="bulk_custom_note"
                  placeholder="mis. SK Jabatan / Iuran Koperasi"
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Target Selector: Department vs Multi-Employee */}
          <div className="space-y-3 rounded-lg border border-border bg-secondary/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Target Penerima</span>
              <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setTargetMode('department')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    targetMode === 'department'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Per Departemen
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('employees')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    targetMode === 'employees'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  Pilih Karyawan ({selectedEmpIds.size})
                </button>
              </div>
            </div>

            {targetMode === 'department' ? (
              <div className="space-y-1">
                <label
                  htmlFor="bulk-custom-dept"
                  className="text-xs font-medium text-foreground"
                >
                  Departemen target
                </label>
                <select
                  id="bulk-custom-dept"
                  name="bulk_custom_dept"
                  value={bulkDepartmentId}
                  onChange={(e) => setBulkDepartmentId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">
                    {activeDepartments.length === 0
                      ? 'Belum ada departemen aktif'
                      : '-- Pilih departemen --'}
                  </option>
                  {activeDepartments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name} ({dept.code}) · {deptEmployeeCounts.get(dept.id) ?? 0} karyawan
                      aktif
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="bulk-custom-emp-search"
                      aria-label="Cari karyawan target komponen kustom"
                      placeholder="Cari nama, kode karyawan, atau departemen…"
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      className="pl-9 bg-card"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSelectAllFiltered}
                    disabled={filteredBulkEmployees.length === 0}
                  >
                    Pilih semua ({filteredBulkEmployees.length})
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetSelection}
                    disabled={selectedEmpIds.size === 0}
                  >
                    Reset
                  </Button>
                </div>

                <div className="max-h-52 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border">
                  {filteredBulkEmployees.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                      Tidak ada karyawan aktif yang cocok dengan pencarian.
                    </p>
                  ) : (
                    filteredBulkEmployees.map((emp) => {
                      const checked = selectedEmpIds.has(emp.id);
                      return (
                        <label
                          key={emp.id}
                          htmlFor={`bulk-emp-${emp.id}`}
                          className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-secondary/40"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              id={`bulk-emp-${emp.id}`}
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleEmployeeSelection(emp.id)}
                              className="h-4 w-4 rounded border-input accent-primary"
                            />
                            <span className="truncate font-medium text-foreground">
                              {emp.full_name}
                            </span>
                            <span className="shrink-0 font-mono text-muted-foreground">
                              {emp.employee_code}
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {emp.department?.name ?? '—'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Menampilkan seluruh {activeEmployees.length} karyawan aktif perusahaan.
            </p>
            <Button type="submit" disabled={submittingBulk || !selectedBulkDef}>
              {submittingBulk ? 'Menerapkan…' : 'Terapkan Massal'}
            </Button>
          </div>
        </form>

        {bulkResult ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs text-[var(--success-text)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold">Hasil Penerapan Massal:</span>
            <span className="tabular-nums">Ditambahkan: {bulkResult.assigned}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Diperbarui: {bulkResult.updated}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Dilewati: {bulkResult.skipped}</span>
          </div>
        ) : null}
      </section>

      {/* Section 3: Daftar Penugasan Karyawan Aktif */}
      <section className="rounded-[10px] border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Daftar Penugasan Karyawan ({filteredAssignments.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Seluruh komponen kustom aktif yang akan otomatis dihitung pada draft &amp; finalisasi
              payroll.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[210px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="custom-assign-search"
                aria-label="Cari penugasan komponen kustom"
                placeholder="Cari karyawan atau komponen…"
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <select
              id="custom-assign-cat-filter"
              name="custom_assign_cat_filter"
              aria-label="Filter kategori penugasan"
              value={assignCatFilter}
              onChange={(e) =>
                setAssignCatFilter(e.target.value as 'all' | PayrollComponentCategory)
              }
              className="min-h-[40px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
            >
              <option value="all">Semua kategori</option>
              <option value="earning">Pendapatan</option>
              <option value="deduction">Potongan</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                <th className="h-11 px-4">Karyawan</th>
                <th className="h-11 px-4">Komponen</th>
                <th className="h-11 px-4 text-right">Nominal</th>
                <th className="h-11 px-4">Periode / Efektif</th>
                <th className="h-11 px-4">Catatan</th>
                <th className="h-11 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredAssignments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Belum ada penugasan komponen kustom yang cocok.
                  </td>
                </tr>
              ) : (
                filteredAssignments.map((item) => {
                  const def = item.component_definition;
                  const isDeduction = def?.category === 'deduction';
                  const isLockedFinal = isCustomAssignmentPeriodLocked(item, periods);
                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">
                          {item.employee?.full_name ?? '—'}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {item.employee?.employee_code ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{def?.name ?? '—'}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {def?.code ?? '—'}
                          </span>
                          {def ? (
                            <StatusChip
                              label={formatCategoryLabel(def.category)}
                              tone={isDeduction ? 'danger' : 'success'}
                            />
                          ) : null}
                          {def ? (
                            <StatusChip
                              label={formatCalcModeLabel(def.calc_mode)}
                              tone="neutral"
                            />
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                          isDeduction ? 'text-[var(--danger-text)]' : 'text-foreground'
                        }`}
                      >
                        {isDeduction ? '-' : '+'}
                        {formatCurrency(item.amount, activeCurrency)}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-muted-foreground">
                        {item.target_period_start
                          ? `Periode ${item.target_period_start.slice(0, 7)} (1 bln)`
                          : `${item.effective_from ? formatDateID(item.effective_from) : '—'} – ${
                              item.effective_to ? formatDateID(item.effective_to) : 'Seterusnya'
                            }`}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground max-w-[200px] truncate">
                        {item.note || '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isLockedFinal ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled
                              title="Periode payroll sudah Final dan terkunci permanen. Gunakan tab Revisi Terkontrol untuk penyesuaian."
                              aria-describedby={`custom-locked-hint-${item.id}`}
                              aria-label={`Penugasan ${def?.name ?? 'komponen'} milik ${
                                item.employee?.full_name ?? 'karyawan'
                              } terkunci (Final)`}
                            >
                              <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              Terkunci (Final)
                            </Button>
                            <span
                              id={`custom-locked-hint-${item.id}`}
                              data-testid="locked-period-action-hint"
                              className="text-[11px] text-muted-foreground"
                            >
                              Periode Final terkunci permanen
                            </span>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDeleteTarget(item)}
                            aria-label={`Hapus penugasan ${def?.name ?? 'komponen'} milik ${
                              item.employee?.full_name ?? 'karyawan'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--danger-text)]" aria-hidden="true" />
                            Hapus
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal: Tambah / Edit Komponen */}
      <Modal
        open={defModalOpen}
        onClose={() => setDefModalOpen(false)}
        title={editingDefId ? 'Edit Komponen Kustom' : 'Tambah Komponen Kustom'}
        subtitle="Gunakan Preset Cepat 1-Klik agar aturan pajak & BPJS langsung sesuai standar."
        size="lg"
      >
        <form onSubmit={handleSaveDefinition} className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-secondary/35 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Preset Cepat 1-Klik
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CUSTOM_PAYROLL_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  title={preset.description}
                  className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:bg-accent transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="custom-def-code" className="text-xs font-medium text-foreground">
                Kode komponen
              </label>
              <Input
                id="custom-def-code"
                name="custom_def_code"
                placeholder="mis. TUNJ_JABATAN"
                value={defCode}
                onChange={(e) => setDefCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-def-name" className="text-xs font-medium text-foreground">
                Nama komponen
              </label>
              <Input
                id="custom-def-name"
                name="custom_def_name"
                placeholder="mis. Tunjangan Jabatan"
                value={defName}
                onChange={(e) => setDefName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="custom-def-category" className="text-xs font-medium text-foreground">
                Kategori
              </label>
              <select
                id="custom-def-category"
                name="custom_def_category"
                value={defCategory}
                onChange={(e) =>
                  handleCategoryChange(e.target.value as PayrollComponentCategory)
                }
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="earning">Pendapatan (Earning)</option>
                <option value="deduction">Potongan (Deduction)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-def-calc-mode" className="text-xs font-medium text-foreground">
                Mode hitung
              </label>
              <select
                id="custom-def-calc-mode"
                name="custom_def_calc_mode"
                value={defCalcMode}
                onChange={(e) => setDefCalcMode(e.target.value as PayrollComponentCalcMode)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="fixed">Tetap (Rutin per Bulan)</option>
                <option value="per_attendance">Per Kehadiran (× Hari Hadir)</option>
                <option value="one_time">Insidental 1 Bulan</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-secondary/25 p-3">
            <p className="text-xs font-medium text-foreground">Perlakuan Pajak &amp; BPJS</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
              <label
                htmlFor="custom-def-taxable"
                className={`flex items-center gap-2 text-xs ${
                  defCategory === 'deduction'
                    ? 'text-muted-foreground opacity-65'
                    : 'text-foreground cursor-pointer'
                }`}
              >
                <input
                  id="custom-def-taxable"
                  type="checkbox"
                  checked={defCategory === 'earning' && defIsTaxable}
                  disabled={defCategory === 'deduction'}
                  onChange={(e) => setDefIsTaxable(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                Objek PPh 21 (masuk penghasilan bruto kena pajak)
              </label>
              <label
                htmlFor="custom-def-bpjs"
                className={`flex items-center gap-2 text-xs ${
                  defCategory === 'deduction'
                    ? 'text-muted-foreground opacity-65'
                    : 'text-foreground cursor-pointer'
                }`}
              >
                <input
                  id="custom-def-bpjs"
                  type="checkbox"
                  checked={defCategory === 'earning' && defIsBpjsBasis}
                  disabled={defCategory === 'deduction'}
                  onChange={(e) => setDefIsBpjsBasis(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                Masuk Basis BPJS (tunjangan tetap)
              </label>
            </div>
            {defCategory === 'deduction' ? (
              <p className="text-[11px] text-muted-foreground">
                Potongan karyawan otomatis non-pajak dan dihitung terpisah dari potongan wajib
                (PPh 21 / BPJS).
              </p>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDefModalOpen(false)}
              disabled={savingDef}
            >
              Batal
            </Button>
            <Button type="submit" disabled={savingDef}>
              {savingDef ? 'Menyimpan…' : 'Simpan Komponen'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Konfirmasi Nominal Besar */}
      <Modal
        open={Boolean(pendingHighAmountConfirm)}
        onClose={() => {
          if (!submittingBulk) setPendingHighAmountConfirm(null);
        }}
        title="Konfirmasi Nominal Besar"
        size="sm"
      >
        {pendingHighAmountConfirm ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              Nominal yang dimasukkan melebihi ambang verifikasi{' '}
              <strong className="tabular-nums">
                {formatCurrency(
                  getCustomPayrollHighAmountThreshold(activeCurrency),
                  activeCurrency,
                )}
              </strong>
              . Pastikan angka tidak kelebihan nol sebelum diterapkan.
            </div>
            <p className="text-sm text-muted-foreground">
              Terapkan komponen{' '}
              <strong className="text-foreground">{pendingHighAmountConfirm.componentName}</strong>{' '}
              sebesar{' '}
              <strong className="tabular-nums text-foreground">
                {formatCurrency(pendingHighAmountConfirm.amount, activeCurrency)}
              </strong>{' '}
              ke <strong className="text-foreground">{pendingHighAmountConfirm.targetSummary}</strong>
              ?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingHighAmountConfirm(null)}
                disabled={submittingBulk}
              >
                Batal
              </Button>
              <Button
                type="button"
                onClick={() => void executeBulkAssign(pendingHighAmountConfirm)}
                disabled={submittingBulk}
              >
                {submittingBulk ? 'Menerapkan…' : 'Ya, Terapkan Nominal Ini'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal: Konfirmasi Hapus Penugasan */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Penugasan Komponen Kustom?"
        size="sm"
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Penugasan{' '}
              <strong className="text-foreground">
                {deleteTarget.component_definition?.name ?? 'komponen'}
              </strong>{' '}
              sebesar{' '}
              <strong className="tabular-nums text-foreground">
                {formatCurrency(deleteTarget.amount, activeCurrency)}
              </strong>{' '}
              untuk{' '}
              <strong className="text-foreground">
                {deleteTarget.employee?.full_name ?? 'karyawan ini'}
              </strong>{' '}
              akan dihapus. Periode payroll yang sudah Final tetap immutable.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleConfirmDeleteAssignment()}
                disabled={deleting}
              >
                {deleting ? 'Menghapus…' : 'Ya, Hapus'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
