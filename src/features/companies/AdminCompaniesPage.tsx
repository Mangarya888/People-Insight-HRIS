import * as React from 'react';
import { Link } from 'react-router-dom';
import { Building2, Plus, RefreshCw } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  companyConfigSchema,
  companyGroupSchema,
  companySchema,
} from '@/features/companies/companySchemas';
import {
  getMyCompanies,
  listCompanyGroups,
  manageCompanyMembership,
  updateCompanyConfig,
  upsertCompany,
  upsertCompanyGroup,
} from '@/features/companies/companyService';
import { listProvisionedProfiles } from '@/features/employees/employeeService';
import { useAuth } from '@/features/auth/useAuth';
import { usePermission } from '@/features/rbac/usePermission';
import { formatDisplayRoleLabel } from '@/lib/format';
import type {
  CompanyGroup,
  CompanyMembershipRole,
  CompanySummary,
  ProvisionedProfile,
} from '@/types/domain';

type CompanyTab = 'companies' | 'groups' | 'settings' | 'memberships';

export function AdminCompaniesPage() {
  const { activeCompanyId } = useAuth();
  // G14.1 F13: Strictly align UI form visibility with PostgreSQL server-side rules
  // - Creating a new Group requires explicit global super_admin (access_control.manage @ global)
  // - Creating a new Company requires explicit global super_admin OR group_admin membership
  // - Managing active company settings/memberships requires company-scoped access_control.manage or organization.manage
  const canCreateGroup = usePermission('access_control.manage', { scopeType: 'global' }).allowed;
  const canManageAccess = usePermission('access_control.manage', 'any').allowed;
  const canManageOrg = usePermission('organization.manage', 'any').allowed;
  const canManageCompany = canManageAccess || canManageOrg;

  const [tab, setTab] = React.useState<CompanyTab>('companies');
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [groups, setGroups] = React.useState<CompanyGroup[]>([]);
  const [companies, setCompanies] = React.useState<CompanySummary[]>([]);
  const [profiles, setProfiles] = React.useState<ProvisionedProfile[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = React.useState('');
  const [createCompanyOpen, setCreateCompanyOpen] = React.useState(false);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);
  const [companyModalError, setCompanyModalError] = React.useState<string | null>(null);
  const [groupModalError, setGroupModalError] = React.useState<string | null>(null);

  const currentCompany = React.useMemo(
    () =>
      companies.find((c) => c.id === activeCompanyId) ??
      companies.find((c) => c.is_current) ??
      companies[0] ??
      null,
    [companies, activeCompanyId],
  );
  const canCreateCompany =
    canCreateGroup || currentCompany?.membership_role === 'group_admin';

  // Group form
  const [groupCode, setGroupCode] = React.useState('');
  const [groupName, setGroupName] = React.useState('');
  const [groupDesc, setGroupDesc] = React.useState('');

  // Company form
  const [coGroupId, setCoGroupId] = React.useState('');
  const [coCode, setCoCode] = React.useState('');
  const [coLegal, setCoLegal] = React.useState('');
  const [coDisplay, setCoDisplay] = React.useState('');
  const [coReg, setCoReg] = React.useState('');
  const [coTax, setCoTax] = React.useState('');
  const [coCity, setCoCity] = React.useState('');
  const [coTimezone, setCoTimezone] = React.useState('Asia/Makassar');
  const [coCurrency, setCoCurrency] = React.useState('IDR');

  // Config form
  const [cfgPrefix, setCfgPrefix] = React.useState('PI-');
  const [cfgStart, setCfgStart] = React.useState('08:00');
  const [cfgEnd, setCfgEnd] = React.useState('17:00');
  const [cfgGrace, setCfgGrace] = React.useState('15');
  const [cfgCrossDept, setCfgCrossDept] = React.useState(true);
  const [cfgFinOt, setCfgFinOt] = React.useState(false);
  const [cfgApprovalEngine, setCfgApprovalEngine] = React.useState(true);

  // Membership form
  const [memProfileId, setMemProfileId] = React.useState('');
  const [memRole, setMemRole] = React.useState<CompanyMembershipRole>('member');
  const [memActive, setMemActive] = React.useState(true);
  const [memReason, setMemReason] = React.useState('');

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    // Load provisioned profiles non-blocking so the Companies list never stalls on secondary lookup
    void Promise.resolve()
      .then(() => listProvisionedProfiles())
      .then((profRes) => {
        setProfiles(Array.isArray(profRes) ? profRes : []);
      })
      .catch(() => {
        setProfiles([]);
      });
    try {
      const [coRes, grpRes] = await Promise.all([
        getMyCompanies(),
        listCompanyGroups().catch(() => [] as CompanyGroup[]),
      ]);
      setCompanies(coRes.companies);
      setGroups(grpRes);
      if (!coGroupId && grpRes.length > 0) setCoGroupId(grpRes[0].id);
      const activeId = selectedCompanyId || coRes.active_company_id || coRes.companies[0]?.id || '';
      setSelectedCompanyId(activeId);
      const sel = coRes.companies.find((c) => c.id === activeId);
      if (sel) {
        setCfgPrefix(sel.employee_code_prefix ?? 'PI-');
        setCfgStart((sel.default_work_start ?? '08:00').slice(0, 5));
        setCfgEnd((sel.default_work_end ?? '17:00').slice(0, 5));
        setCfgGrace(String(sel.default_late_grace_minutes ?? 15));
        setCfgCrossDept(Boolean(sel.allow_cross_dept_assignments ?? true));
        setCfgFinOt(Boolean(sel.require_finance_overtime_approval ?? false));
        setCfgApprovalEngine(Boolean(sel.enable_enterprise_approval_engine ?? true));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data perusahaan.');
    } finally {
      setLoading(false);
    }
  }, [coGroupId, selectedCompanyId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupModalError(null);
    setErrorMsg(null);
    setToastMsg(null);
    if (!groupCode.trim() && !groupName.trim()) {
      setGroupModalError('Kode grup dan nama grup wajib diisi.');
      return;
    }
    const parsed = companyGroupSchema.safeParse({
      code: groupCode,
      name: groupName,
      description: groupDesc,
      is_active: true,
    });
    if (!parsed.success) {
      setGroupModalError(parsed.error.issues[0]?.message ?? 'Data grup tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await upsertCompanyGroup(null, parsed.data);
      setGroupCode('');
      setGroupName('');
      setGroupDesc('');
      setGroupModalError(null);
      setCreateGroupOpen(false);
      setToastMsg('Grup perusahaan berhasil disimpan.');
      await loadAll();
    } catch (err) {
      setGroupModalError(err instanceof Error ? err.message : 'Gagal menyimpan grup.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompanyModalError(null);
    setErrorMsg(null);
    setToastMsg(null);
    if (!coCode.trim() && !coLegal.trim() && !coDisplay.trim()) {
      setCompanyModalError('Lengkapi Kode, Nama Legal, dan Nama Tampilan perusahaan terlebih dahulu.');
      return;
    }
    const parsed = companySchema.safeParse({
      group_id: coGroupId,
      code: coCode,
      legal_name: coLegal,
      display_name: coDisplay,
      registration_number_demo: coReg,
      tax_id_demo: coTax,
      city: coCity,
      timezone: coTimezone,
      currency: coCurrency,
      is_active: true,
    });
    if (!parsed.success) {
      setCompanyModalError(parsed.error.issues[0]?.message ?? 'Data perusahaan tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await upsertCompany(null, parsed.data);
      setCoCode('');
      setCoLegal('');
      setCoDisplay('');
      setCompanyModalError(null);
      setCreateCompanyOpen(false);
      setToastMsg('Perusahaan baru berhasil ditambahkan dengan konfigurasi HR terisolasi.');
      await loadAll();
    } catch (err) {
      setCompanyModalError(err instanceof Error ? err.message : 'Gagal menyimpan perusahaan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompanyId) return;
    setErrorMsg(null);
    setToastMsg(null);
    const parsed = companyConfigSchema.safeParse({
      employee_code_prefix: cfgPrefix,
      default_work_start: cfgStart,
      default_work_end: cfgEnd,
      default_late_grace_minutes: Number(cfgGrace) || 0,
      allow_cross_dept_assignments: cfgCrossDept,
      require_finance_overtime_approval: cfgFinOt,
      enable_enterprise_approval_engine: cfgApprovalEngine,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Konfigurasi HR tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await updateCompanyConfig(selectedCompanyId, parsed.data);
      setToastMsg('Konfigurasi HR perusahaan berhasil diperbarui.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi perusahaan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompanyId || !memProfileId.trim()) {
      setErrorMsg('Pilih perusahaan dan masukkan Profile ID pengguna.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    setSaving(true);
    try {
      await manageCompanyMembership({
        profileId: memProfileId.trim(),
        companyId: selectedCompanyId,
        membershipRole: memRole,
        isActive: memActive,
        revokeReason: memActive ? undefined : memReason,
      });
      setToastMsg(
        memActive
          ? 'Keanggotaan perusahaan berhasil ditetapkan.'
          : 'Keanggotaan perusahaan berhasil dicabut secara langsung.',
      );
      setMemProfileId('');
      setMemReason('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengelola keanggotaan perusahaan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell role="admin" pageTitle="Perusahaan">
      <div className="space-y-6">
        <PageHeader
          title="Perusahaan"
          description="Kelola grup perusahaan, entitas perusahaan terisolasi, konfigurasi HR per perusahaan, serta keanggotaan akses pengguna."
          action={
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'companies' && canCreateCompany ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setErrorMsg(null);
                    setCompanyModalError(null);
                    setCreateCompanyOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Tambah Perusahaan
                </Button>
              ) : null}
              {tab === 'groups' && canCreateGroup ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setErrorMsg(null);
                    setGroupModalError(null);
                    setCreateGroupOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Tambah Grup
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Muat ulang
              </Button>
            </div>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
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

        <div className="flex flex-wrap gap-6 border-b border-border" role="tablist">
          {(
            [
              ['companies', `Perusahaan (${loading && companies.length === 0 ? '…' : companies.length})`],
              ['groups', `Grup (${loading && groups.length === 0 ? '…' : groups.length})`],
              ['settings', 'Pengaturan HR Perusahaan'],
              ['memberships', 'Keanggotaan Pengguna'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`border-b-2 pb-2.5 text-sm font-medium ${
                tab === id
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'companies' ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {companies.map((c) => (
              <div
                key={c.id}
                className="rounded-[10px] border border-border bg-card p-4 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                    <p className="text-sm font-semibold text-foreground">
                      {c.display_name} ({c.code})
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {c.legal_name} · Grup: {c.group_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Zona waktu: {c.timezone} · Mata uang: {c.currency} · Peran Anda:{' '}
                    {formatDisplayRoleLabel(c.membership_role)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {c.is_current ? <StatusChip label="Aktif Dipilih" tone="info" /> : null}
                  <StatusChip
                    label={c.is_active ? 'Aktif' : 'Nonaktif'}
                    tone={c.is_active ? 'success' : 'neutral'}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'groups' ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {groups.map((g) => (
              <div
                key={g.id}
                className="rounded-[10px] border border-border bg-card p-4 flex items-center justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {g.name} ({g.code})
                  </p>
                  {g.description ? <p className="text-xs text-muted-foreground">{g.description}</p> : null}
                </div>
                <StatusChip label={g.is_active ? 'Aktif' : 'Nonaktif'} tone={g.is_active ? 'success' : 'neutral'} />
              </div>
            ))}
          </div>
        ) : tab === 'settings' ? (
          <form
            onSubmit={handleSaveConfig}
            className="max-w-xl rounded-[10px] border border-border bg-card p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-foreground">Pengaturan HR Spesifik Perusahaan</h2>
            <div className="space-y-1">
              <label htmlFor="cfg-co" className="text-xs font-medium text-foreground">Perusahaan Target</label>
              <select
                id="cfg-co"
                name="cfg_co"
                value={selectedCompanyId}
                onChange={(e) => setSelectedCompanyId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-prefix" className="text-xs font-medium text-foreground">Prefix Kode Karyawan</label>
                <Input id="cfg-prefix" value={cfgPrefix} onChange={(e) => setCfgPrefix(e.target.value)} />
              </div>
              <div>
                <label htmlFor="cfg-grace" className="text-xs font-medium text-foreground">Toleransi Telat (Menit)</label>
                <Input id="cfg-grace" type="number" min={0} max={120} value={cfgGrace} onChange={(e) => setCfgGrace(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-start" className="text-xs font-medium text-foreground">Jam Masuk Default</label>
                <Input id="cfg-start" value={cfgStart} onChange={(e) => setCfgStart(e.target.value)} />
              </div>
              <div>
                <label htmlFor="cfg-end" className="text-xs font-medium text-foreground">Jam Pulang Default</label>
                <Input id="cfg-end" value={cfgEnd} onChange={(e) => setCfgEnd(e.target.value)} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Hierarki jam kerja aktif: <strong>Shift Karyawan</strong> &gt;{' '}
              <strong>Default Perusahaan</strong> &gt; <strong>Pengaturan Kantor</strong>.
            </p>
            <div className="space-y-2 text-xs text-foreground">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cfgCrossDept} onChange={(e) => setCfgCrossDept(e.target.checked)} />
                Izinkan penugasan lintas departemen
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cfgFinOt} onChange={(e) => setCfgFinOt(e.target.checked)} />
                Wajib persetujuan Finance untuk lembur
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cfgApprovalEngine} onChange={(e) => setCfgApprovalEngine(e.target.checked)} />
                Aktifkan alur persetujuan bertingkat (Approval Engine) untuk perusahaan ini
              </label>
            </div>
            {canManageCompany ? (
              <Button type="submit" disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan Pengaturan Perusahaan'}
              </Button>
            ) : null}
          </form>
        ) : (
          <form
            onSubmit={handleSaveMembership}
            className="max-w-xl rounded-[10px] border border-border bg-card p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-foreground">Kelola Keanggotaan Pengguna Perusahaan</h2>
            <p className="text-xs text-muted-foreground">
              Pencabutan keanggotaan langsung menghentikan akses perusahaan dan menghapus konteks aktif pengguna di server.
            </p>
            <div>
              <label htmlFor="mem-co" className="text-xs font-medium text-foreground">Perusahaan</label>
              <select
                id="mem-co"
                name="mem_co"
                value={selectedCompanyId}
                onChange={(e) => setSelectedCompanyId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
            {profiles.length > 0 ? (
              <div className="space-y-1">
                <label htmlFor="mem-profile-picker" className="text-xs font-medium text-foreground">
                  Pilih Akun Pengguna Terdaftar
                </label>
                <select
                  id="mem-profile-picker"
                  name="mem_profile_picker"
                  value={profiles.some((p) => p.id === memProfileId) ? memProfileId : ''}
                  onChange={(e) => setMemProfileId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">— Pilih pengguna dari direktori —</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.linked_employee_code ? `${p.linked_employee_code} · ` : ''}
                      {p.role === 'admin' ? 'Admin' : 'Karyawan'} ({p.id.slice(0, 8)}…)
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="mem-profile" className="text-xs font-medium text-foreground">
                Profile UUID Pengguna *
              </label>
              <Input
                id="mem-profile"
                value={memProfileId}
                onChange={(e) => setMemProfileId(e.target.value)}
                placeholder="Pilih pengguna di atas atau tempel UUID profil"
              />
              <p className="text-[11px] text-muted-foreground">
                Untuk membuat akun login baru atau reset sandi karyawan, gunakan menu{' '}
                <Link to="/admin/employees" className="font-medium text-primary hover:underline">
                  Karyawan → Kelola Akun
                </Link>
                .
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mem-role" className="text-xs font-medium text-foreground">Peran Keanggotaan</label>
                <select
                  id="mem-role"
                  name="mem_role"
                  value={memRole}
                  onChange={(e) => setMemRole(e.target.value as CompanyMembershipRole)}
                  className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="member">Anggota (Member)</option>
                  <option value="company_admin">Admin Perusahaan</option>
                  {canCreateGroup ? <option value="group_admin">Admin Grup</option> : null}
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <input type="checkbox" checked={memActive} onChange={(e) => setMemActive(e.target.checked)} />
                  Status Aktif (nonaktifkan untuk mencabut)
                </label>
              </div>
            </div>
            {!memActive ? (
              <div>
                <label htmlFor="mem-reason" className="text-xs font-medium text-foreground">Alasan Pencabutan</label>
                <Input id="mem-reason" value={memReason} onChange={(e) => setMemReason(e.target.value)} placeholder="Contoh: Mutasi entitas" />
              </div>
            ) : null}
            {canManageCompany ? (
              <Button type="submit" disabled={saving}>
                {saving ? 'Memproses…' : memActive ? 'Simpan Keanggotaan' : 'Cabut Akses Perusahaan'}
              </Button>
            ) : null}
          </form>
        )}

        {/* Create Company Modal */}
        <Modal
          open={createCompanyOpen && canCreateCompany}
          onClose={() => {
            if (!saving) setCreateCompanyOpen(false);
          }}
          title="Tambah Perusahaan Baru"
          subtitle="Entitas baru akan memiliki konfigurasi HR, departemen, dan data terisolasi."
          size="lg"
          closeButtonLabel="Tutup form tambah perusahaan"
          closeOnBackdrop={!saving}
          closeOnEscape={!saving}
          closeDisabled={saving}
        >
          <form onSubmit={handleCreateCompany} className="space-y-3" noValidate>
            {companyModalError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {companyModalError}
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="co-group" className="text-xs font-medium text-foreground">
                Grup Perusahaan *
              </label>
              <select
                id="co-group"
                name="co_group"
                value={coGroupId}
                onChange={(e) => setCoGroupId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.code} · {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="co-code" className="text-xs font-medium text-foreground">
                  Kode *
                </label>
                <Input id="co-code" value={coCode} onChange={(e) => setCoCode(e.target.value)} placeholder="PI-SG" />
              </div>
              <div>
                <label htmlFor="co-curr" className="text-xs font-medium text-foreground">
                  Mata Uang (ISO) *
                </label>
                <Input id="co-curr" value={coCurrency} onChange={(e) => setCoCurrency(e.target.value)} placeholder="IDR" />
              </div>
            </div>
            <div>
              <label htmlFor="co-legal" className="text-xs font-medium text-foreground">
                Nama Legal *
              </label>
              <Input id="co-legal" value={coLegal} onChange={(e) => setCoLegal(e.target.value)} placeholder="PT Contoh Nusantara" />
            </div>
            <div>
              <label htmlFor="co-display" className="text-xs font-medium text-foreground">
                Nama Tampilan *
              </label>
              <Input id="co-display" value={coDisplay} onChange={(e) => setCoDisplay(e.target.value)} placeholder="Contoh Nusantara" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="co-reg" className="text-xs font-medium text-foreground">
                  No. Registrasi
                </label>
                <Input id="co-reg" value={coReg} onChange={(e) => setCoReg(e.target.value)} />
              </div>
              <div>
                <label htmlFor="co-tax" className="text-xs font-medium text-foreground">
                  NPWP / Tax ID
                </label>
                <Input id="co-tax" value={coTax} onChange={(e) => setCoTax(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="co-city" className="text-xs font-medium text-foreground">
                  Kota
                </label>
                <Input id="co-city" value={coCity} onChange={(e) => setCoCity(e.target.value)} />
              </div>
              <div>
                <label htmlFor="co-tz" className="text-xs font-medium text-foreground">
                  Zona Waktu *
                </label>
                <Input id="co-tz" value={coTimezone} onChange={(e) => setCoTimezone(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateCompanyOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan Perusahaan'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Create Group Modal */}
        <Modal
          open={createGroupOpen && canCreateGroup}
          onClose={() => {
            if (!saving) setCreateGroupOpen(false);
          }}
          title="Tambah Grup Perusahaan"
          size="md"
          closeButtonLabel="Tutup form tambah grup"
          closeOnBackdrop={!saving}
          closeOnEscape={!saving}
          closeDisabled={saving}
        >
          <form onSubmit={handleCreateGroup} className="space-y-3" noValidate>
            {groupModalError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
              >
                {groupModalError}
              </div>
            ) : null}
            <div>
              <label htmlFor="grp-code" className="text-xs font-medium text-foreground">
                Kode Grup *
              </label>
              <Input id="grp-code" value={groupCode} onChange={(e) => setGroupCode(e.target.value)} placeholder="GRP-HOLDING" />
            </div>
            <div>
              <label htmlFor="grp-name" className="text-xs font-medium text-foreground">
                Nama Grup *
              </label>
              <Input id="grp-name" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Nusantara Holding Group" />
            </div>
            <div>
              <label htmlFor="grp-desc" className="text-xs font-medium text-foreground">
                Deskripsi
              </label>
              <Input id="grp-desc" value={groupDesc} onChange={(e) => setGroupDesc(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateGroupOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan Grup'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </AppShell>
  );
}
