import * as React from 'react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  branchSchema,
  businessUnitSchema,
  departmentHierarchySchema,
  jobGradeSchema,
  jobPositionSchema,
} from '@/features/organization/organizationSchemas';
import {
  adminUpsertBranch,
  adminUpsertBusinessUnit,
  adminUpsertDepartmentHierarchy,
  adminUpsertJobGrade,
  adminUpsertJobPosition,
} from '@/features/organization/organizationService';
import type {
  Branch,
  BusinessUnit,
  Employee,
  EmploymentClassification,
  HierarchicalDepartment,
  JobGrade,
  JobPosition,
  OfficeLocation,
  OrganizationTreeResponse,
} from '@/types/domain';

interface MasterPanelsProps {
  section: 'business-units' | 'branches' | 'departments' | 'grades' | 'positions';
  tree: OrganizationTreeResponse;
  employees: Employee[];
  officeLocations: OfficeLocation[];
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

const CLASSIFICATION_OPTIONS: { value: EmploymentClassification; label: string }[] = [
  { value: 'executive', label: 'Eksekutif' },
  { value: 'managerial', label: 'Manajerial' },
  { value: 'specialist', label: 'Spesialis' },
  { value: 'staff', label: 'Staf' },
  { value: 'operational', label: 'Operasional' },
  { value: 'intern', label: 'Magang' },
];

export function OrganizationMasterPanels({
  section,
  tree,
  employees,
  officeLocations,
  onChanged,
  onError,
}: MasterPanelsProps) {
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const [saving, setSaving] = React.useState(false);
  const [deptSearch, setDeptSearch] = React.useState('');
  const [deptStatusFilter, setDeptStatusFilter] = React.useState<'all' | 'active' | 'inactive'>('all');

  // Business Unit state
  const [buEditId, setBuEditId] = React.useState<string | null>(null);
  const [buCode, setBuCode] = React.useState('');
  const [buName, setBuName] = React.useState('');
  const [buDesc, setBuDesc] = React.useState('');
  const [buHead, setBuHead] = React.useState('');
  const [buActive, setBuActive] = React.useState(true);

  // Branch state
  const [brEditId, setBrEditId] = React.useState<string | null>(null);
  const [brCode, setBrCode] = React.useState('');
  const [brName, setBrName] = React.useState('');
  const [brOfficeId, setBrOfficeId] = React.useState('');
  const [brCity, setBrCity] = React.useState('');
  const [brAddress, setBrAddress] = React.useState('');
  const [brTimezone, setBrTimezone] = React.useState('Asia/Makassar');
  const [brHq, setBrHq] = React.useState(false);
  const [brActive, setBrActive] = React.useState(true);

  // Department hierarchy state
  const [deptEditId, setDeptEditId] = React.useState<string | null>(null);
  const [deptCode, setDeptCode] = React.useState('');
  const [deptName, setDeptName] = React.useState('');
  const [deptParentId, setDeptParentId] = React.useState('');
  const [deptBuId, setDeptBuId] = React.useState('');
  const [deptBranchId, setDeptBranchId] = React.useState('');
  const [deptHeadId, setDeptHeadId] = React.useState('');
  const [deptActive, setDeptActive] = React.useState(true);

  // Job Grade state
  const [gradeEditId, setGradeEditId] = React.useState<string | null>(null);
  const [gradeCode, setGradeCode] = React.useState('');
  const [gradeName, setGradeName] = React.useState('');
  const [gradeLevel, setGradeLevel] = React.useState('1');
  const [gradeDesc, setGradeDesc] = React.useState('');
  const [gradeActive, setGradeActive] = React.useState(true);

  // Job Position state
  const [posEditId, setPosEditId] = React.useState<string | null>(null);
  const [posCode, setPosCode] = React.useState('');
  const [posTitle, setPosTitle] = React.useState('');
  const [posDeptId, setPosDeptId] = React.useState('');
  const [posBuId, setPosBuId] = React.useState('');
  const [posGradeId, setPosGradeId] = React.useState('');
  const [posClass, setPosClass] = React.useState<EmploymentClassification>('staff');
  const [posDesc, setPosDesc] = React.useState('');
  const [posActive, setPosActive] = React.useState(true);

  const loadBuForEdit = (bu: BusinessUnit) => {
    setBuEditId(bu.id);
    setBuCode(bu.code);
    setBuName(bu.name);
    setBuDesc(bu.description ?? '');
    setBuHead(bu.head_employee_id ?? '');
    setBuActive(bu.is_active);
  };

  const resetBu = () => {
    setBuEditId(null);
    setBuCode('');
    setBuName('');
    setBuDesc('');
    setBuHead('');
    setBuActive(true);
  };

  const submitBu = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = businessUnitSchema.safeParse({
      id: buEditId,
      code: buCode,
      name: buName,
      description: buDesc,
      head_employee_id: buHead || null,
      is_active: buActive,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data unit bisnis tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await adminUpsertBusinessUnit(parsed.data);
      resetBu();
      await onChanged('Unit bisnis berhasil disimpan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan unit bisnis.');
    } finally {
      setSaving(false);
    }
  };

  const loadBranchForEdit = (b: Branch) => {
    setBrEditId(b.id);
    setBrCode(b.code);
    setBrName(b.name);
    setBrOfficeId(b.office_location_id ?? '');
    setBrCity(b.city ?? '');
    setBrAddress(b.address ?? '');
    setBrTimezone(b.timezone);
    setBrHq(b.is_headquarters);
    setBrActive(b.is_active);
  };

  const resetBranch = () => {
    setBrEditId(null);
    setBrCode('');
    setBrName('');
    setBrOfficeId('');
    setBrCity('');
    setBrAddress('');
    setBrTimezone('Asia/Makassar');
    setBrHq(false);
    setBrActive(true);
  };

  const submitBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = branchSchema.safeParse({
      id: brEditId,
      code: brCode,
      name: brName,
      office_location_id: brOfficeId || null,
      city: brCity,
      address: brAddress,
      timezone: brTimezone,
      is_headquarters: brHq,
      is_active: brActive,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data cabang tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await adminUpsertBranch(parsed.data);
      resetBranch();
      await onChanged('Cabang berhasil disimpan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan cabang.');
    } finally {
      setSaving(false);
    }
  };

  const loadDeptForEdit = (d: HierarchicalDepartment) => {
    setDeptEditId(d.id);
    setDeptCode(d.code);
    setDeptName(d.name);
    setDeptParentId(d.parent_department_id ?? '');
    setDeptBuId(d.business_unit_id ?? '');
    setDeptBranchId(d.branch_id ?? '');
    setDeptHeadId(d.head_employee_id ?? '');
    setDeptActive(d.is_active);
  };

  const resetDept = () => {
    setDeptEditId(null);
    setDeptCode('');
    setDeptName('');
    setDeptParentId('');
    setDeptBuId('');
    setDeptBranchId('');
    setDeptHeadId('');
    setDeptActive(true);
  };

  const submitDept = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = departmentHierarchySchema.safeParse({
      id: deptEditId,
      code: deptCode,
      name: deptName,
      parent_department_id: deptParentId || null,
      business_unit_id: deptBuId || null,
      branch_id: deptBranchId || null,
      head_employee_id: deptHeadId || null,
      is_active: deptActive,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data departemen tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await adminUpsertDepartmentHierarchy(parsed.data);
      resetDept();
      await onChanged('Hierarki departemen berhasil disimpan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan departemen.');
    } finally {
      setSaving(false);
    }
  };

  const loadGradeForEdit = (g: JobGrade) => {
    setGradeEditId(g.id);
    setGradeCode(g.code);
    setGradeName(g.name);
    setGradeLevel(String(g.grade_level));
    setGradeDesc(g.description ?? '');
    setGradeActive(g.is_active);
  };

  const resetGrade = () => {
    setGradeEditId(null);
    setGradeCode('');
    setGradeName('');
    setGradeLevel('1');
    setGradeDesc('');
    setGradeActive(true);
  };

  const submitGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = jobGradeSchema.safeParse({
      id: gradeEditId,
      code: gradeCode,
      name: gradeName,
      grade_level: Number(gradeLevel),
      description: gradeDesc,
      is_active: gradeActive,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data job grade tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await adminUpsertJobGrade(parsed.data);
      resetGrade();
      await onChanged('Job grade berhasil disimpan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan job grade.');
    } finally {
      setSaving(false);
    }
  };

  const loadPosForEdit = (p: JobPosition) => {
    setPosEditId(p.id);
    setPosCode(p.code);
    setPosTitle(p.title);
    setPosDeptId(p.department_id ?? '');
    setPosBuId(p.business_unit_id ?? '');
    setPosGradeId(p.job_grade_id ?? '');
    setPosClass(p.employment_classification);
    setPosDesc(p.description ?? '');
    setPosActive(p.is_active);
  };

  const resetPos = () => {
    setPosEditId(null);
    setPosCode('');
    setPosTitle('');
    setPosDeptId('');
    setPosBuId('');
    setPosGradeId('');
    setPosClass('staff');
    setPosDesc('');
    setPosActive(true);
  };

  const submitPos = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = jobPositionSchema.safeParse({
      id: posEditId,
      code: posCode,
      title: posTitle,
      department_id: posDeptId || null,
      business_unit_id: posBuId || null,
      job_grade_id: posGradeId || null,
      employment_classification: posClass,
      description: posDesc,
      is_active: posActive,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data posisi jabatan tidak valid.');
      return;
    }
    setSaving(true);
    try {
      await adminUpsertJobPosition(parsed.data);
      resetPos();
      await onChanged('Posisi jabatan berhasil disimpan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan posisi jabatan.');
    } finally {
      setSaving(false);
    }
  };

  if (section === 'business-units') {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={submitBu} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            {buEditId ? 'Ubah Unit Bisnis' : 'Tambah Unit Bisnis'}
          </h3>
          <div>
            <label htmlFor="bu-code" className="mb-1 block text-xs font-medium">Kode *</label>
            <Input id="bu-code" value={buCode} onChange={(e) => setBuCode(e.target.value)} placeholder="BU-OPS" />
          </div>
          <div>
            <label htmlFor="bu-name" className="mb-1 block text-xs font-medium">Nama Unit Bisnis *</label>
            <Input id="bu-name" value={buName} onChange={(e) => setBuName(e.target.value)} placeholder="Operasional Regional" />
          </div>
          <div>
            <label htmlFor="bu-head" className="mb-1 block text-xs font-medium">Kepala Unit Bisnis</label>
            <select
              id="bu-head"
              name="bu_head"
              value={buHead}
              onChange={(e) => setBuHead(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Belum ditetapkan</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_code} — {emp.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bu-desc" className="mb-1 block text-xs font-medium">Deskripsi</label>
            <Input id="bu-desc" value={buDesc} onChange={(e) => setBuDesc(e.target.value)} placeholder="Keterangan singkat" />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={buActive} onChange={(e) => setBuActive(e.target.checked)} />
            Unit bisnis aktif
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>Simpan</Button>
            {buEditId && <Button type="button" variant="outline" size="sm" onClick={resetBu}>Batal</Button>}
          </div>
        </form>

        <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-foreground">Daftar Unit Bisnis & Departemen Terkait</h3>
          {tree.business_units.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada unit bisnis.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[var(--muted-foreground)]">
                    <th className="py-2 pr-3">Kode</th>
                    <th className="py-2 pr-3">Nama</th>
                    <th className="py-2 pr-3">Kepala</th>
                    <th className="py-2 pr-3">Departemen Terkait</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {tree.business_units.map((bu) => {
                    const linkedDepts = tree.departments.filter((d) => d.business_unit_id === bu.id);
                    return (
                      <tr key={bu.id} className="border-b border-border/60">
                        <td className="py-2 pr-3 font-mono">{bu.code}</td>
                        <td className="py-2 pr-3 font-medium">{bu.name}</td>
                        <td className="py-2 pr-3">{bu.head_name ?? '—'}</td>
                        <td className="py-2 pr-3">{linkedDepts.length > 0 ? linkedDepts.map((d) => d.name).join(', ') : '—'}</td>
                        <td className="py-2 pr-3">
                          <StatusChip label={bu.is_active ? 'Aktif' : 'Nonaktif'} tone={bu.is_active ? 'success' : 'neutral'} />
                        </td>
                        <td className="py-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => loadBuForEdit(bu)}>Edit</Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'branches') {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={submitBranch} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            {brEditId ? 'Ubah Cabang' : 'Tambah Cabang'}
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Kaitan ke lokasi geofence bersifat opsional dan tetap menjaga aturan singleton kantor aktif.
          </p>
          <div>
            <label htmlFor="br-code" className="mb-1 block text-xs font-medium">Kode Cabang *</label>
            <Input id="br-code" value={brCode} onChange={(e) => setBrCode(e.target.value)} placeholder="BR-DPS" />
          </div>
          <div>
            <label htmlFor="br-name" className="mb-1 block text-xs font-medium">Nama Cabang *</label>
            <Input id="br-name" value={brName} onChange={(e) => setBrName(e.target.value)} placeholder="Kantor Pusat Denpasar" />
          </div>
          <div>
            <label htmlFor="br-office" className="mb-1 block text-xs font-medium">Lokasi Kantor Geofence (Opsional)</label>
            <select
              id="br-office"
              name="br_office"
              value={brOfficeId}
              onChange={(e) => setBrOfficeId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Tanpa kaitan lokasi geofence</option>
              {officeLocations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.is_active ? 'Aktif' : 'Nonaktif'})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="br-city" className="mb-1 block text-xs font-medium">Kota</label>
              <Input id="br-city" value={brCity} onChange={(e) => setBrCity(e.target.value)} placeholder="Denpasar" />
            </div>
            <div>
              <label htmlFor="br-tz" className="mb-1 block text-xs font-medium">Zona Waktu</label>
              <Input id="br-tz" value={brTimezone} onChange={(e) => setBrTimezone(e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="br-addr" className="mb-1 block text-xs font-medium">Alamat</label>
            <Input id="br-addr" value={brAddress} onChange={(e) => setBrAddress(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={brHq} onChange={(e) => setBrHq(e.target.checked)} />
              Kantor Pusat (HQ)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={brActive} onChange={(e) => setBrActive(e.target.checked)} />
              Cabang aktif
            </label>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>Simpan</Button>
            {brEditId && <Button type="button" variant="outline" size="sm" onClick={resetBranch}>Batal</Button>}
          </div>
        </form>

        <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-foreground">Daftar Cabang</h3>
          {tree.branches.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada cabang terdaftar.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[var(--muted-foreground)]">
                    <th className="py-2 pr-3">Kode</th>
                    <th className="py-2 pr-3">Nama Cabang</th>
                    <th className="py-2 pr-3">Kota / TZ</th>
                    <th className="py-2 pr-3">Geofence</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {tree.branches.map((b) => (
                    <tr key={b.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-mono">{b.code}</td>
                      <td className="py-2 pr-3 font-medium">
                        {b.name} {b.is_headquarters && <StatusChip label="HQ" tone="info" className="ml-1" />}
                      </td>
                      <td className="py-2 pr-3">{b.city ?? '—'} · {b.timezone}</td>
                      <td className="py-2 pr-3">{b.office_location_name ?? '—'}</td>
                      <td className="py-2 pr-3">
                        <StatusChip label={b.is_active ? 'Aktif' : 'Nonaktif'} tone={b.is_active ? 'success' : 'neutral'} />
                      </td>
                      <td className="py-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => loadBranchForEdit(b)}>Edit</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'departments') {
    const filteredDepts = tree.departments.filter((d) => {
      const q = deptSearch.trim().toLowerCase();
      const matchesQ = !q || d.code.toLowerCase().includes(q) || d.name.toLowerCase().includes(q);
      const matchesStatus =
        deptStatusFilter === 'all' ||
        (deptStatusFilter === 'active' && d.is_active) ||
        (deptStatusFilter === 'inactive' && !d.is_active);
      return matchesQ && matchesStatus;
    });

    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={submitDept} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            {deptEditId ? 'Ubah Departemen Hierarkis' : 'Tambah Departemen'}
          </h3>
          <div>
            <label htmlFor="dept-code" className="mb-1 block text-xs font-medium">Kode *</label>
            <Input id="dept-code" value={deptCode} onChange={(e) => setDeptCode(e.target.value)} placeholder="IT-DEV" />
          </div>
          <div>
            <label htmlFor="dept-name" className="mb-1 block text-xs font-medium">Nama Departemen *</label>
            <Input id="dept-name" value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Pengembangan Sistem" />
          </div>
          <div>
            <label htmlFor="dept-parent" className="mb-1 block text-xs font-medium">Departemen Induk</label>
            <select
              id="dept-parent"
              name="dept_parent"
              value={deptParentId}
              onChange={(e) => setDeptParentId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Departemen Tingkat Atas (Root)</option>
              {tree.departments
                .filter((d) => d.id !== deptEditId)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="dept-bu" className="mb-1 block text-xs font-medium">Unit Bisnis</label>
            <select
              id="dept-bu"
              name="dept_bu"
              value={deptBuId}
              onChange={(e) => setDeptBuId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Tanpa unit bisnis</option>
              {tree.business_units.map((bu) => (
                <option key={bu.id} value={bu.id}>{bu.code} — {bu.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dept-branch" className="mb-1 block text-xs font-medium">Cabang Utama</label>
            <select
              id="dept-branch"
              name="dept_branch"
              value={deptBranchId}
              onChange={(e) => setDeptBranchId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Semua / belum ditetapkan</option>
              {tree.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dept-head" className="mb-1 block text-xs font-medium">Kepala Departemen</label>
            <select
              id="dept-head"
              name="dept_head"
              value={deptHeadId}
              onChange={(e) => setDeptHeadId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Belum ditetapkan</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.employee_code} — {emp.full_name}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={deptActive} onChange={(e) => setDeptActive(e.target.checked)} />
            Departemen aktif
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>Simpan</Button>
            {deptEditId && <Button type="button" variant="outline" size="sm" onClick={resetDept}>Batal</Button>}
          </div>
        </form>

        <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">Daftar Departemen</h3>
            <div className="flex flex-wrap gap-2">
              <Input
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Cari kode / nama..."
                className="h-8 w-44 text-xs"
              />
              <select
                id="org-dept-status-filter"
                name="organization_department_status_filter"
                aria-label="Filter status departemen"
                value={deptStatusFilter}
                onChange={(e) => setDeptStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                className="h-8 rounded-[8px] border border-border bg-white px-2 text-xs"
              >
                <option value="all">Semua status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Nama</th>
                  <th className="py-2 pr-3">Induk</th>
                  <th className="py-2 pr-3">Kepala</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredDepts.map((d) => {
                  const parent = tree.departments.find((p) => p.id === d.parent_department_id);
                  return (
                    <tr key={d.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-mono">{d.code}</td>
                      <td className="py-2 pr-3 font-medium">{d.name}</td>
                      <td className="py-2 pr-3">{parent ? `${parent.code} · ${parent.name}` : 'Root'}</td>
                      <td className="py-2 pr-3">{d.head_name ?? '—'}</td>
                      <td className="py-2 pr-3">
                        <StatusChip label={d.is_active ? 'Aktif' : 'Nonaktif'} tone={d.is_active ? 'success' : 'neutral'} />
                      </td>
                      <td className="py-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => loadDeptForEdit(d)}>Edit</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'grades') {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={submitGrade} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            {gradeEditId ? 'Ubah Job Grade' : 'Tambah Job Grade'}
          </h3>
          <div>
            <label htmlFor="jg-code" className="mb-1 block text-xs font-medium">Kode Grade *</label>
            <Input id="jg-code" value={gradeCode} onChange={(e) => setGradeCode(e.target.value)} placeholder="G-05" />
          </div>
          <div>
            <label htmlFor="jg-name" className="mb-1 block text-xs font-medium">Nama Grade *</label>
            <Input id="jg-name" value={gradeName} onChange={(e) => setGradeName(e.target.value)} placeholder="Senior Specialist" />
          </div>
          <div>
            <label htmlFor="jg-level" className="mb-1 block text-xs font-medium">Level / Peringkat (1–99) *</label>
            <Input id="jg-level" type="number" min={1} max={99} value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)} />
          </div>
          <div>
            <label htmlFor="jg-desc" className="mb-1 block text-xs font-medium">Deskripsi</label>
            <Input id="jg-desc" value={gradeDesc} onChange={(e) => setGradeDesc(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={gradeActive} onChange={(e) => setGradeActive(e.target.checked)} />
            Grade aktif
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>Simpan</Button>
            {gradeEditId && <Button type="button" variant="outline" size="sm" onClick={resetGrade}>Batal</Button>}
          </div>
        </form>

        <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-foreground">Daftar Job Grade</h3>
          {tree.job_grades.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada job grade.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[var(--muted-foreground)]">
                    <th className="py-2 pr-3">Kode</th>
                    <th className="py-2 pr-3">Nama Grade</th>
                    <th className="py-2 pr-3">Level</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {tree.job_grades.map((g) => (
                    <tr key={g.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-mono">{g.code}</td>
                      <td className="py-2 pr-3 font-medium">{g.name}</td>
                      <td className="py-2 pr-3">Level {g.grade_level}</td>
                      <td className="py-2 pr-3">
                        <StatusChip label={g.is_active ? 'Aktif' : 'Nonaktif'} tone={g.is_active ? 'success' : 'neutral'} />
                      </td>
                      <td className="py-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => loadGradeForEdit(g)}>Edit</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <form onSubmit={submitPos} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
        <h3 className="text-sm font-semibold text-foreground">
          {posEditId ? 'Ubah Posisi Jabatan' : 'Tambah Posisi Jabatan'}
        </h3>
        <div>
          <label htmlFor="pos-code" className="mb-1 block text-xs font-medium">Kode Posisi *</label>
          <Input id="pos-code" value={posCode} onChange={(e) => setPosCode(e.target.value)} placeholder="POS-SE" />
        </div>
        <div>
          <label htmlFor="pos-title" className="mb-1 block text-xs font-medium">Nama Posisi *</label>
          <Input id="pos-title" value={posTitle} onChange={(e) => setPosTitle(e.target.value)} placeholder="Senior Software Engineer" />
        </div>
        <div>
          <label htmlFor="pos-dept" className="mb-1 block text-xs font-medium">Departemen</label>
          <select
            id="pos-dept"
            name="pos_dept"
            value={posDeptId}
            onChange={(e) => setPosDeptId(e.target.value)}
            className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
          >
            <option value="">Lintas departemen</option>
            {tree.departments.map((d) => (
              <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="pos-bu" className="mb-1 block text-xs font-medium">Unit Bisnis</label>
          <select
            id="pos-bu"
            name="pos_bu"
            value={posBuId}
            onChange={(e) => setPosBuId(e.target.value)}
            className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
          >
            <option value="">Umum</option>
            {tree.business_units.map((bu) => (
              <option key={bu.id} value={bu.id}>{bu.code} — {bu.name}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="pos-grade" className="mb-1 block text-xs font-medium">Job Grade</label>
            <select
              id="pos-grade"
              name="pos_grade"
              value={posGradeId}
              onChange={(e) => setPosGradeId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Belum ditetapkan</option>
              {tree.job_grades.map((g) => (
                <option key={g.id} value={g.id}>{g.code} (L{g.grade_level})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pos-class" className="mb-1 block text-xs font-medium">Klasifikasi *</label>
            <select
              id="pos-class"
              name="pos_class"
              value={posClass}
              onChange={(e) => setPosClass(e.target.value as EmploymentClassification)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              {CLASSIFICATION_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="pos-desc" className="mb-1 block text-xs font-medium">Deskripsi Pekerjaan</label>
          <Input id="pos-desc" value={posDesc} onChange={(e) => setPosDesc(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={posActive} onChange={(e) => setPosActive(e.target.checked)} />
          Posisi aktif
        </label>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={saving}>Simpan</Button>
          {posEditId && <Button type="button" variant="outline" size="sm" onClick={resetPos}>Batal</Button>}
        </div>
      </form>

      <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
        <h3 className="text-sm font-semibold text-foreground">Daftar Posisi Jabatan</h3>
        {tree.job_positions.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada posisi jabatan.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Posisi</th>
                  <th className="py-2 pr-3">Departemen</th>
                  <th className="py-2 pr-3">Grade / Klasifikasi</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {tree.job_positions.map((p) => (
                  <tr key={p.id} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-mono">{p.code}</td>
                    <td className="py-2 pr-3 font-medium">{p.title}</td>
                    <td className="py-2 pr-3">{p.department_name ?? '—'}</td>
                    <td className="py-2 pr-3">{p.job_grade_code ?? '—'} · {p.employment_classification}</td>
                    <td className="py-2 pr-3">
                      <StatusChip label={p.is_active ? 'Aktif' : 'Nonaktif'} tone={p.is_active ? 'success' : 'neutral'} />
                    </td>
                    <td className="py-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => loadPosForEdit(p)}>Edit</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
