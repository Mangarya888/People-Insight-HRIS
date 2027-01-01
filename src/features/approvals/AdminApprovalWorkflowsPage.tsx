import * as React from 'react';
import { Info, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  approvalWorkflowFormSchema,
  slugifyWorkflowCode,
  type ApprovalStepFormValues,
} from '@/features/approvals/approvalEngineSchemas';
import {
  APPROVAL_MODULE_LABELS,
  APPROVER_TYPE_LABELS,
  listApprovalWorkflows,
  upsertApprovalWorkflow,
} from '@/features/approvals/approvalEngineService';
import { useAuth } from '@/features/auth/useAuth';
import { listEmployees } from '@/features/employees/employeeService';
import { adminGetOrganizationTree } from '@/features/organization/organizationService';
import { usePermission } from '@/features/rbac/usePermission';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  ApprovalEscalationTarget,
  ApprovalModuleType,
  ApprovalWorkflowWithSteps,
  Employee,
  OrganizationTreeResponse,
  RbacScopeType,
} from '@/types/domain';

const DEFAULT_STEP: ApprovalStepFormValues = {
  step_order: 1,
  parallel_group_key: 'seq_1',
  approval_mode: 'all',
  step_name: 'Persetujuan Atasan Langsung',
  approver_type: 'solid_manager',
  target_role_code: null,
  target_employee_id: null,
  allow_delegation: true,
  skip_if_unassigned: true,
  sla_hours: 24,
  escalation_target: 'hr',
};

export function AdminApprovalWorkflowsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeCompanyId, companies, companySwitchNonce } = useAuth();
  const activeTimezone =
    (companies ?? []).find((c) => c.id === activeCompanyId)?.timezone || 'Asia/Makassar';
  const canManageAccess = usePermission('access_control.manage', 'any').allowed;
  const canManageOrg = usePermission('organization.manage', 'any').allowed;
  const canEdit = canManageAccess || canManageOrg;

  const [workflows, setWorkflows] = React.useState<ApprovalWorkflowWithSteps[]>([]);
  const [orgTree, setOrgTree] = React.useState<OrganizationTreeResponse | null>(null);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [moduleFilter, setModuleFilter] = React.useState<ApprovalModuleType | ''>('');
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [builderOpen, setBuilderOpen] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Builder form state
  const [workflowCode, setWorkflowCode] = React.useState('leave_custom');
  const [codeManuallyEdited, setCodeManuallyEdited] = React.useState(false);
  const [moduleType, setModuleType] = React.useState<ApprovalModuleType>('leave');
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [scopeType, setScopeType] = React.useState<RbacScopeType>('global');
  const [scopeId, setScopeId] = React.useState('');
  const [effectiveFrom, setEffectiveFrom] = React.useState(() =>
    getTodayInTimezoneISO(activeTimezone),
  );
  const [steps, setSteps] = React.useState<ApprovalStepFormValues[]>([DEFAULT_STEP]);

  const openNewBuilder = () => {
    setWorkflowCode('leave_custom');
    setCodeManuallyEdited(false);
    setModuleType('leave');
    setName('');
    setDescription('');
    setScopeType('global');
    setScopeId('');
    setEffectiveFrom(getTodayInTimezoneISO(activeTimezone));
    setSteps([DEFAULT_STEP]);
    setErrorMsg(null);
    setBuilderOpen(true);
  };

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!codeManuallyEdited) {
      const slug = slugifyWorkflowCode(nextName, moduleType);
      setWorkflowCode(slug || `${moduleType}_custom`);
    }
  };

  const handleModuleTypeChange = (nextModule: ApprovalModuleType) => {
    setModuleType(nextModule);
    if (!codeManuallyEdited) {
      const slug = slugifyWorkflowCode(name, nextModule);
      setWorkflowCode(slug || `${nextModule}_custom`);
    }
  };

  const loadWorkflows = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [rows, tree, emps] = await Promise.all([
        listApprovalWorkflows(moduleFilter || null),
        adminGetOrganizationTree(false).catch(() => null),
        listEmployees(activeCompanyId).catch(() => [] as Employee[]),
      ]);
      setWorkflows(rows);
      setOrgTree(tree);
      setEmployees(emps.filter((e) => e.status === 'active'));
    } catch (err) {
      setErrorMsg(
        mapFriendlyError(err, 'Gagal memuat daftar workflow persetujuan.'),
      );
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, moduleFilter]);

  React.useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows, activeCompanyId, companySwitchNonce]);

  const handleAddStep = () => {
    const nextOrder = steps.length > 0 ? steps[steps.length - 1].step_order + 1 : 1;
    setSteps((prev) => [
      ...prev,
      {
        ...DEFAULT_STEP,
        step_order: nextOrder,
        parallel_group_key: `seq_${prev.length + 1}`,
        step_name: `Langkah Persetujuan ${prev.length + 1}`,
        approver_type: 'hr',
        skip_if_unassigned: false,
      },
    ]);
  };

  const handleUpdateStep = (idx: number, patch: Partial<ApprovalStepFormValues>) => {
    setSteps((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  const handleRemoveStep = (idx: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCloneToBuilder = (wf: ApprovalWorkflowWithSteps) => {
    setWorkflowCode(wf.workflow_code);
    setCodeManuallyEdited(true);
    setModuleType(wf.module_type);
    setName(wf.name);
    setDescription(wf.description ?? '');
    setScopeType(wf.scope_type);
    setScopeId(wf.scope_id ?? '');
    setEffectiveFrom(getTodayInTimezoneISO(activeTimezone));
    setSteps(
      wf.steps.map((s) => ({
        step_order: s.step_order,
        parallel_group_key: s.parallel_group_key,
        approval_mode: s.approval_mode,
        step_name: s.step_name,
        approver_type: s.approver_type,
        target_role_code: s.target_role_code,
        target_employee_id: s.target_employee_id,
        allow_delegation: s.allow_delegation,
        skip_if_unassigned: s.skip_if_unassigned,
        sla_hours: s.sla_hours,
        escalation_target: s.escalation_target,
      })),
    );
    setErrorMsg(null);
    setBuilderOpen(true);
    setSuccessMsg(`Template ${wf.workflow_code} v${wf.version} dimuat ke editor untuk membuat versi baru.`);
  };

  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsed = approvalWorkflowFormSchema.safeParse({
      workflow_code: workflowCode,
      module_type: moduleType,
      name,
      description,
      scope_type: scopeType,
      scope_id: scopeType === 'global' ? null : scopeId || null,
      effective_from: effectiveFrom,
      effective_to: null,
      is_active: true,
      steps,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Konfigurasi workflow tidak valid.');
      return;
    }

    setSaving(true);
    try {
      const res = await upsertApprovalWorkflow(parsed.data);
      setBuilderOpen(false);
      setSuccessMsg(
        `Alur ${res.workflow_code} v${res.version} (${res.step_count} langkah) berhasil disimpan.`,
      );
      await loadWorkflows();
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal menyimpan workflow.'));
    } finally {
      setSaving(false);
    }
  };

  const content = (
      <div className="space-y-5">
        {!embedded ? (
          <PageHeader
            title="Alur Persetujuan"
            description="Susun alur persetujuan berversi (sekuensial & paralel), batas SLA, delegasi, serta target eskalasi untuk Cuti, Lembur, Koreksi Absensi, dan Payroll."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {canEdit ? (
                  <Button type="button" size="sm" onClick={openNewBuilder}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Buat Alur Baru
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadWorkflows()}
                  disabled={loading}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Muat ulang
                </Button>
              </div>
            }
          />
        ) : null}

        <div className="flex items-start gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-4 py-2.5 text-xs text-[var(--info-text)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Alur Berjenjang &amp; Delegasi Persetujuan:</strong> Aktifkan opsi{' '}
            <em>Izinkan Delegasi</em> pada langkah persetujuan agar pejabat pengganti resmi dapat
            memproses pengajuan sementara ketika atasan utama sedang cuti atau dinas tanpa berbagi
            akun.
          </p>
        </div>

        {errorMsg && !builderOpen ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {successMsg ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success-text)]"
          >
            {successMsg}
          </div>
        ) : null}

        {/* Full-Width Existing Workflows Directory */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Daftar Alur Persetujuan ({workflows.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                id="wf-list-module-filter"
                name="workflow_list_module_filter"
                aria-label="Filter modul workflow"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as ApprovalModuleType | '')}
                className="min-h-[36px] rounded-lg border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="">Semua modul</option>
                <option value="leave">Izin &amp; Cuti</option>
                <option value="overtime">Lembur</option>
                <option value="attendance_correction">Koreksi Absensi</option>
                <option value="payroll">Payroll</option>
              </select>
              {embedded && canEdit ? (
                <Button type="button" size="sm" onClick={openNewBuilder}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Buat Alur Baru
                </Button>
              ) : null}
            </div>
          </div>

          {loading ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Memuat daftar alur persetujuan…
            </div>
          ) : workflows.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Belum ada alur persetujuan terdaftar.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {workflows.map((wf) => (
                <div
                  key={wf.id}
                  className="rounded-[10px] border border-border bg-card p-4 space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {wf.name}{' '}
                          <span className="font-normal text-xs text-muted-foreground">
                            ({wf.workflow_code} · v{wf.version})
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Modul: {APPROVAL_MODULE_LABELS[wf.module_type]} · Cakupan: {wf.scope_type} ·
                          Efektif {wf.effective_from}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusChip
                          label={wf.is_active ? 'Aktif' : 'Arsip'}
                          tone={wf.is_active ? 'success' : 'neutral'}
                        />
                        {wf.is_locked ? <StatusChip label="Terkunci" tone="info" /> : null}
                      </div>
                    </div>

                    <ol className="space-y-1.5 border-t border-border pt-2.5 text-xs">
                      {wf.steps.map((s) => (
                        <li
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-secondary/50 px-2.5 py-1.5"
                        >
                          <span className="font-medium text-foreground">
                            Tahap {s.step_order} ({s.approval_mode === 'all' ? 'Semua' : 'Salah Satu'}): {s.step_name} —{' '}
                            {APPROVER_TYPE_LABELS[s.approver_type] ?? s.approver_type}
                          </span>
                          <span className="text-muted-foreground">
                            SLA {s.sla_hours}j · Eskalasi: {s.escalation_target}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {canEdit ? (
                    <div className="flex justify-end pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCloneToBuilder(wf)}
                      >
                        Buat Versi Baru dari Ini
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Workflow Builder Modal */}
        <Modal
          open={builderOpen && canEdit}
          onClose={() => {
            if (!saving) setBuilderOpen(false);
          }}
          title="Editor Alur Persetujuan (Berversi)"
          subtitle="Menyimpan kode yang sudah ada otomatis membuat versi baru agar pengajuan lama tetap utuh."
          size="xl"
          closeButtonLabel="Tutup editor alur persetujuan"
          closeOnBackdrop={!saving}
          closeOnEscape={!saving}
          closeDisabled={saving}
        >
          <form onSubmit={handleSaveWorkflow} className="space-y-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {errorMsg}
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor="wf-name" className="text-xs font-medium text-foreground">
                Nama Alur *
              </label>
              <Input
                id="wf-name"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Contoh: Persetujuan Cuti Multi-Tahap"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="wf-code" className="text-xs font-medium text-foreground">
                  Kode Alur *
                </label>
                <Input
                  id="wf-code"
                  value={workflowCode}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setWorkflowCode(e.target.value);
                  }}
                  placeholder="leave_default"
                />
                <p className="text-[11px] text-muted-foreground">
                  Otomatis dibuat dari Nama Alur (huruf kecil &amp; underscore); dapat diedit manual.
                </p>
              </div>
              <div className="space-y-1">
                <label htmlFor="wf-module" className="text-xs font-medium text-foreground">
                  Modul *
                </label>
                <select
                  id="wf-module"
                  name="workflow_module_type"
                  value={moduleType}
                  onChange={(e) => handleModuleTypeChange(e.target.value as ApprovalModuleType)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="leave">Izin &amp; Cuti</option>
                  <option value="overtime">Lembur</option>
                  <option value="attendance_correction">Koreksi Absensi</option>
                  <option value="payroll">Payroll</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="wf-scope-type" className="text-xs font-medium text-foreground">
                  Cakupan Alur *
                </label>
                <select
                  id="wf-scope-type"
                  name="workflow_scope_type"
                  value={scopeType}
                  onChange={(e) => {
                    const next = e.target.value as RbacScopeType;
                    setScopeType(next);
                    setScopeId(next === 'company' ? (activeCompanyId ?? '') : '');
                  }}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="global">Global</option>
                  <option value="company">Perusahaan</option>
                  <option value="department">Departemen</option>
                  <option value="branch">Cabang</option>
                  <option value="business_unit">Unit Bisnis</option>
                </select>
              </div>
              {scopeType !== 'global' ? (
                <div className="space-y-1">
                  <label htmlFor="wf-scope-id" className="text-xs font-medium text-foreground">
                    Target Cakupan *
                  </label>
                  <select
                    id="wf-scope-id"
                    name="workflow_scope_id"
                    value={scopeId}
                    onChange={(e) => setScopeId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="">Pilih entitas</option>
                    {scopeType === 'company'
                      ? (companies ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.display_name}
                          </option>
                        ))
                      : scopeType === 'department'
                        ? (orgTree?.departments ?? []).map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.code} — {d.name}
                            </option>
                          ))
                        : scopeType === 'branch'
                          ? (orgTree?.branches ?? []).map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.code} — {b.name}
                              </option>
                            ))
                          : (orgTree?.business_units ?? []).map((bu) => (
                              <option key={bu.id} value={bu.id}>
                                {bu.code} — {bu.name}
                              </option>
                            ))}
                  </select>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="wf-eff" className="text-xs font-medium text-foreground">
                  Berlaku Mulai *
                </label>
                <Input
                  id="wf-eff"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="wf-desc" className="text-xs font-medium text-foreground">
                  Deskripsi Singkat
                </label>
                <Input
                  id="wf-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Opsional"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">
                  Langkah Persetujuan ({steps.length})
                </p>
                <Button type="button" variant="outline" size="sm" onClick={handleAddStep}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Tambah langkah
                </Button>
              </div>

              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-border bg-secondary/40 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Tahap #{step.step_order}
                    </span>
                    {steps.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveStep(idx)}
                        className="rounded p-1 text-muted-foreground hover:text-[var(--danger-text)]"
                        aria-label={`Hapus langkah ${idx + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-muted-foreground">
                        Urutan (sama = paralel)
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        value={step.step_order}
                        onChange={(e) =>
                          handleUpdateStep(idx, {
                            step_order: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`wf-step-${idx}-mode`}
                        className="text-[11px] text-muted-foreground"
                      >
                        Mode Persetujuan
                      </label>
                      <select
                        id={`wf-step-${idx}-mode`}
                        name={`step_${idx}_approval_mode`}
                        value={step.approval_mode}
                        onChange={(e) =>
                          handleUpdateStep(idx, { approval_mode: e.target.value as 'all' | 'any' })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                      >
                        <option value="all">Semua (AND)</option>
                        <option value="any">Salah Satu (OR)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-muted-foreground">Nama Langkah</label>
                    <Input
                      value={step.step_name}
                      onChange={(e) => handleUpdateStep(idx, { step_name: e.target.value })}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor={`wf-step-${idx}-approver-type`}
                        className="text-[11px] text-muted-foreground"
                      >
                        Pihak Penyetuju
                      </label>
                      <select
                        id={`wf-step-${idx}-approver-type`}
                        name={`step_${idx}_approver_type`}
                        value={step.approver_type}
                        onChange={(e) =>
                          handleUpdateStep(idx, {
                            approver_type: e.target.value as ApprovalStepFormValues['approver_type'],
                            target_role_code:
                              e.target.value === 'specific_role' ? 'company_admin' : null,
                            target_employee_id: null,
                          })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                      >
                        <option value="solid_manager">Atasan Langsung</option>
                        <option value="department_head">Kepala Departemen</option>
                        <option value="hr">HR</option>
                        <option value="finance">Finance</option>
                        <option value="specific_role">Peran Spesifik</option>
                        <option value="specific_employee">Karyawan Spesifik</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Batas SLA (Jam)</label>
                      <Input
                        type="number"
                        min={1}
                        max={720}
                        value={step.sla_hours}
                        onChange={(e) =>
                          handleUpdateStep(idx, {
                            sla_hours: Math.max(1, Number(e.target.value) || 24),
                          })
                        }
                      />
                    </div>
                  </div>

                  {step.approver_type === 'specific_role' ? (
                    <div>
                      <label
                        htmlFor={`wf-step-${idx}-target-role`}
                        className="text-[11px] text-muted-foreground"
                      >
                        Peran Target
                      </label>
                      <select
                        id={`wf-step-${idx}-target-role`}
                        name={`step_${idx}_target_role_code`}
                        value={step.target_role_code ?? 'company_admin'}
                        onChange={(e) =>
                          handleUpdateStep(idx, { target_role_code: e.target.value })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="company_admin">Admin Perusahaan</option>
                        <option value="hr_manager">Manajer SDM</option>
                        <option value="finance_approver">Approver Keuangan</option>
                        <option value="department_manager">Manajer Departemen</option>
                      </select>
                    </div>
                  ) : null}

                  {step.approver_type === 'specific_employee' ? (
                    <div>
                      <label
                        htmlFor={`wf-step-${idx}-target-emp`}
                        className="text-[11px] text-muted-foreground"
                      >
                        Karyawan Target
                      </label>
                      <select
                        id={`wf-step-${idx}-target-emp`}
                        name={`step_${idx}_target_employee_id`}
                        value={step.target_employee_id ?? ''}
                        onChange={(e) =>
                          handleUpdateStep(idx, { target_employee_id: e.target.value || null })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                      >
                        <option value="">Pilih karyawan aktif</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.employee_code} — {emp.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div>
                    <label
                      htmlFor={`wf-step-${idx}-escalation`}
                      className="text-[11px] text-muted-foreground"
                    >
                      Target Eskalasi SLA
                    </label>
                    <select
                      id={`wf-step-${idx}-escalation`}
                      name={`step_${idx}_escalation_target`}
                      value={step.escalation_target}
                      onChange={(e) =>
                        handleUpdateStep(idx, {
                          escalation_target: e.target.value as ApprovalEscalationTarget,
                        })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground"
                    >
                      <option value="hr">HR Manager / Admin</option>
                      <option value="finance">Finance Approver</option>
                      <option value="company_admin">Admin Perusahaan</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-4 text-[11px] text-foreground">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={step.allow_delegation}
                        onChange={(e) =>
                          handleUpdateStep(idx, { allow_delegation: e.target.checked })
                        }
                      />
                      Izinkan delegasi
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={step.skip_if_unassigned}
                        onChange={(e) =>
                          handleUpdateStep(idx, { skip_if_unassigned: e.target.checked })
                        }
                      />
                      Lewati jika kosong
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBuilderOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Menyimpan versi…' : 'Simpan Versi Workflow'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
  );

  if (embedded) return content;

  return (
    <AppShell role="admin" pageTitle="Alur Persetujuan">
      {content}
    </AppShell>
  );
}
