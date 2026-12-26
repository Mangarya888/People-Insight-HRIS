import * as React from 'react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  employeeAssignmentSchema,
  reportingLineSchema,
} from '@/features/organization/organizationSchemas';
import {
  adminAssignEmployee,
  adminEndEmployeeAssignment,
  adminGetEmployeeAssignmentHistory,
  adminUpsertReportingLine,
} from '@/features/organization/organizationService';
import { getTodayWitaISO } from '@/lib/geo';
import type {
  AssignmentType,
  Employee,
  EmployeeAssignmentHistoryResponse,
  OrganizationTreeResponse,
  ReportingLineType,
} from '@/types/domain';

interface EmployeeAssignmentsPanelProps {
  mode: 'assignments' | 'reporting';
  tree: OrganizationTreeResponse;
  employees: Employee[];
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

const ASSIGNMENT_TYPE_LABELS: Record<AssignmentType, string> = {
  primary: 'Utama (Primary)',
  secondary: 'Sekunder / Lintas Dept',
  acting: 'Pelaksana Tugas (Acting)',
};

export function EmployeeAssignmentsPanel({
  mode,
  tree,
  employees,
  onChanged,
  onError,
}: EmployeeAssignmentsPanelProps) {
  const todayWita = getTodayWitaISO();
  const activeEmployees = employees.filter((e) => e.status === 'active');

  const [empSearch, setEmpSearch] = React.useState('');
  const [selectedEmpId, setSelectedEmpId] = React.useState('');
  const [history, setHistory] = React.useState<EmployeeAssignmentHistoryResponse | null>(null);
  const [loadingHistory, setLoadingHistory] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Assignment form state
  const [assignType, setAssignType] = React.useState<AssignmentType>('primary');
  const [deptId, setDeptId] = React.useState('');
  const [posId, setPosId] = React.useState('');
  const [gradeId, setGradeId] = React.useState('');
  const [branchId, setBranchId] = React.useState('');
  const [buId, setBuId] = React.useState('');
  const [effectiveFrom, setEffectiveFrom] = React.useState(todayWita);
  const [effectiveTo, setEffectiveTo] = React.useState('');
  const [allocationPct, setAllocationPct] = React.useState('100');
  const [assignNote, setAssignNote] = React.useState('');
  const [autoClosePrev, setAutoClosePrev] = React.useState(true);

  // End assignment inline date
  const [endingId, setEndingId] = React.useState<string | null>(null);
  const [endDateInput, setEndDateInput] = React.useState(todayWita);

  // Reporting line form state
  const [mgrEmpId, setMgrEmpId] = React.useState('');
  const [lineType, setLineType] = React.useState<ReportingLineType>('solid');
  const [rlDeptId, setRlDeptId] = React.useState('');
  const [rlFrom, setRlFrom] = React.useState(todayWita);
  const [rlTo, setRlTo] = React.useState('');
  const [rlNote, setRlNote] = React.useState('');
  const [rlAutoClose, setRlAutoClose] = React.useState(true);

  const filteredEmployees = employees.filter((e) => {
    const q = empSearch.trim().toLowerCase();
    return (
      !q ||
      e.employee_code.toLowerCase().includes(q) ||
      e.full_name.toLowerCase().includes(q)
    );
  });

  const loadHistory = React.useCallback(
    async (empId: string) => {
      if (!empId) {
        setHistory(null);
        return;
      }
      setLoadingHistory(true);
      try {
        const res = await adminGetEmployeeAssignmentHistory(empId);
        setHistory(res);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Gagal memuat riwayat penugasan.');
      } finally {
        setLoadingHistory(false);
      }
    },
    [onError],
  );

  React.useEffect(() => {
    void loadHistory(selectedEmpId);
  }, [selectedEmpId, loadHistory]);

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = employeeAssignmentSchema.safeParse({
      employee_id: selectedEmpId,
      assignment_type: assignType,
      department_id: deptId,
      job_position_id: posId || null,
      job_grade_id: gradeId || null,
      branch_id: branchId || null,
      business_unit_id: buId || null,
      effective_from: effectiveFrom,
      effective_to: effectiveTo || null,
      allocation_pct: Number(allocationPct),
      note: assignNote,
      auto_close_previous: autoClosePrev,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data penugasan tidak valid.');
      return;
    }

    setSaving(true);
    try {
      await adminAssignEmployee(parsed.data);
      setAssignNote('');
      await onChanged('Penugasan karyawan berhasil disimpan.');
      await loadHistory(selectedEmpId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan penugasan.');
    } finally {
      setSaving(false);
    }
  };

  const handleEndAssignment = async (assignmentId: string) => {
    setSaving(true);
    try {
      await adminEndEmployeeAssignment({
        assignment_id: assignmentId,
        effective_to: endDateInput,
      });
      setEndingId(null);
      await onChanged('Penugasan diakhiri dengan riwayat tetap tersimpan.');
      await loadHistory(selectedEmpId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal mengakhiri penugasan.');
    } finally {
      setSaving(false);
    }
  };

  const handleReportingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = reportingLineSchema.safeParse({
      employee_id: selectedEmpId,
      manager_employee_id: mgrEmpId,
      line_type: lineType,
      department_id: rlDeptId || null,
      effective_from: rlFrom,
      effective_to: rlTo || null,
      note: rlNote,
      is_active: true,
      auto_close_previous: rlAutoClose,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data garis pelaporan tidak valid.');
      return;
    }

    setSaving(true);
    try {
      await adminUpsertReportingLine(parsed.data);
      setRlNote('');
      await onChanged('Garis pelaporan berhasil disimpan.');
      await loadHistory(selectedEmpId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan garis pelaporan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[12px] border border-border bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="org-emp-search" className="mb-1 block text-xs font-medium">
              Cari karyawan
            </label>
            <Input
              id="org-emp-search"
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder="Ketik kode atau nama karyawan..."
            />
          </div>
          <div>
            <label htmlFor="org-emp-select" className="mb-1 block text-xs font-medium">
              Pilih karyawan untuk dikelola & lihat riwayat
            </label>
            <select
              id="org-emp-select"
              name="org_emp_select"
              value={selectedEmpId}
              onChange={(e) => setSelectedEmpId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">-- Pilih karyawan --</option>
              {filteredEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employee_code} — {emp.full_name} ({emp.status})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {mode === 'assignments' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <form onSubmit={handleAssignSubmit} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
            <h3 className="text-sm font-semibold text-foreground">
              Tetapkan Penugasan Karyawan
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Penugasan utama aktif menyinkronkan departemen & jabatan master. Penugasan sekunder/acting tidak mengganti departemen utama.
            </p>
            <div>
              <label htmlFor="as-type" className="mb-1 block text-xs font-medium">Tipe Penugasan *</label>
              <select
                id="as-type"
                name="as_type"
                value={assignType}
                onChange={(e) => setAssignType(e.target.value as AssignmentType)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="primary">Utama (Primary)</option>
                <option value="secondary">Sekunder / Lintas Departemen</option>
                <option value="acting">Acting (Berbatas Waktu)</option>
              </select>
            </div>
            <div>
              <label htmlFor="as-dept" className="mb-1 block text-xs font-medium">Departemen *</label>
              <select
                id="as-dept"
                name="as_dept"
                value={deptId}
                onChange={(e) => setDeptId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="">Pilih departemen</option>
                {tree.departments.filter((d) => d.is_active).map((d) => (
                  <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="as-pos" className="mb-1 block text-xs font-medium">Posisi Jabatan</label>
              <select
                id="as-pos"
                name="as_pos"
                value={posId}
                onChange={(e) => setPosId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="">Gunakan jabatan saat ini</option>
                {tree.job_positions.filter((p) => p.is_active).map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="as-grade" className="mb-1 block text-xs font-medium">Job Grade</label>
                <select
                  id="as-grade"
                  name="as_grade"
                  value={gradeId}
                  onChange={(e) => setGradeId(e.target.value)}
                  className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
                >
                  <option value="">Otomatis / kosong</option>
                  {tree.job_grades.filter((g) => g.is_active).map((g) => (
                    <option key={g.id} value={g.id}>{g.code}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="as-alloc" className="mb-1 block text-xs font-medium">Alokasi (%)</label>
                <Input
                  id="as-alloc"
                  type="number"
                  min={1}
                  max={100}
                  value={allocationPct}
                  onChange={(e) => setAllocationPct(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="as-bu" className="mb-1 block text-xs font-medium">Unit Bisnis</label>
                <select
                  id="as-bu"
                  name="as_bu"
                  value={buId}
                  onChange={(e) => setBuId(e.target.value)}
                  className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
                >
                  <option value="">Ikut dept/posisi</option>
                  {tree.business_units.filter((b) => b.is_active).map((b) => (
                    <option key={b.id} value={b.id}>{b.code}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="as-br" className="mb-1 block text-xs font-medium">Cabang</label>
                <select
                  id="as-br"
                  name="as_br"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
                >
                  <option value="">Ikut departemen</option>
                  {tree.branches.filter((b) => b.is_active).map((b) => (
                    <option key={b.id} value={b.id}>{b.code}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="as-from" className="mb-1 block text-xs font-medium">Mulai Berlaku *</label>
                <Input id="as-from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
              </div>
              <div>
                <label htmlFor="as-to" className="mb-1 block text-xs font-medium">
                  Berakhir {assignType === 'acting' ? '*' : '(Opsional)'}
                </label>
                <Input id="as-to" type="date" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} />
              </div>
            </div>
            <div>
              <label htmlFor="as-note" className="mb-1 block text-xs font-medium">Catatan</label>
              <Input id="as-note" value={assignNote} onChange={(e) => setAssignNote(e.target.value)} placeholder="Nomor SK / alasan penugasan" />
            </div>
            {assignType === 'primary' && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={autoClosePrev} onChange={(e) => setAutoClosePrev(e.target.checked)} />
                Tutup otomatis penugasan utama sebelumnya
              </label>
            )}
            <Button type="submit" size="sm" disabled={saving || !selectedEmpId}>
              Simpan Penugasan
            </Button>
          </form>

          <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
            <h3 className="text-sm font-semibold text-foreground">
              Riwayat & Penugasan Aktif Karyawan
            </h3>
            {!selectedEmpId ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">
                Pilih karyawan pada kotak di atas untuk melihat dan mengelola riwayat penugasan.
              </p>
            ) : loadingHistory ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">Memuat riwayat penugasan...</p>
            ) : !history || history.assignments.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada catatan penugasan.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-2 pr-3">Tipe</th>
                      <th className="py-2 pr-3">Departemen & Posisi</th>
                      <th className="py-2 pr-3">Periode Berlaku</th>
                      <th className="py-2 pr-3">Alokasi</th>
                      <th className="py-2">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.assignments.map((a) => (
                      <tr key={a.id} className="border-b border-border/60">
                        <td className="py-2 pr-3">
                          <StatusChip
                            label={ASSIGNMENT_TYPE_LABELS[a.assignment_type]}
                            tone={a.assignment_type === 'primary' ? 'success' : 'info'}
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <div className="font-medium">{a.department_name}</div>
                          <div className="text-[var(--muted-foreground)]">{a.position_title_snapshot}</div>
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {a.effective_from} {a.effective_to ? `s.d. ${a.effective_to}` : '— sekarang'}
                        </td>
                        <td className="py-2 pr-3">{a.allocation_pct}%</td>
                        <td className="py-2">
                          {endingId === a.id ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="date"
                                value={endDateInput}
                                onChange={(e) => setEndDateInput(e.target.value)}
                                className="h-7 w-32 text-xs"
                              />
                              <Button
                                type="button"
                                size="sm"
                                disabled={saving}
                                onClick={() => void handleEndAssignment(a.id)}
                              >
                                Konfirmasi
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setEndingId(null)}
                              >
                                Batal
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEndingId(a.id);
                                setEndDateInput(a.effective_to ?? todayWita);
                              }}
                            >
                              Akhiri
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <form onSubmit={handleReportingSubmit} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
            <h3 className="text-sm font-semibold text-foreground">
              Tetapkan Garis Pelaporan
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Garis solid aktif menyinkronkan atasan langsung untuk persetujuan, sedangkan dotted bersifat matriks/lintas unit. Siklus hierarki ditolak otomatis oleh database.
            </p>
            <div>
              <label htmlFor="rl-mgr" className="mb-1 block text-xs font-medium">Atasan Pelaporan *</label>
              <select
                id="rl-mgr"
                name="rl_mgr"
                value={mgrEmpId}
                onChange={(e) => setMgrEmpId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="">Pilih atasan</option>
                {activeEmployees
                  .filter((e) => e.id !== selectedEmpId)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.full_name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="rl-type" className="mb-1 block text-xs font-medium">Jenis Garis *</label>
              <select
                id="rl-type"
                name="rl_type"
                value={lineType}
                onChange={(e) => setLineType(e.target.value as ReportingLineType)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="solid">Solid Line (Atasan Struktural Utama)</option>
                <option value="dotted">Dotted Line (Koordinasi / Proyek)</option>
              </select>
            </div>
            <div>
              <label htmlFor="rl-dept" className="mb-1 block text-xs font-medium">Departemen Konteks (Opsional)</label>
              <select
                id="rl-dept"
                name="rl_dept"
                value={rlDeptId}
                onChange={(e) => setRlDeptId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="">Umum</option>
                {tree.departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="rl-from" className="mb-1 block text-xs font-medium">Mulai Berlaku *</label>
                <Input id="rl-from" type="date" value={rlFrom} onChange={(e) => setRlFrom(e.target.value)} />
              </div>
              <div>
                <label htmlFor="rl-to" className="mb-1 block text-xs font-medium">Berakhir</label>
                <Input id="rl-to" type="date" value={rlTo} onChange={(e) => setRlTo(e.target.value)} />
              </div>
            </div>
            <div>
              <label htmlFor="rl-note" className="mb-1 block text-xs font-medium">Catatan</label>
              <Input id="rl-note" value={rlNote} onChange={(e) => setRlNote(e.target.value)} />
            </div>
            {lineType === 'solid' && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={rlAutoClose} onChange={(e) => setRlAutoClose(e.target.checked)} />
                Tutup otomatis garis solid sebelumnya
              </label>
            )}
            <Button type="submit" size="sm" disabled={saving || !selectedEmpId}>
              Simpan Garis Pelaporan
            </Button>
          </form>

          <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
            <h3 className="text-sm font-semibold text-foreground">
              Riwayat Garis Pelaporan Karyawan
            </h3>
            {!selectedEmpId ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">
                Pilih karyawan pada kotak di atas untuk mengelola dan meninjau garis pelaporan.
              </p>
            ) : loadingHistory ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">Memuat riwayat pelaporan...</p>
            ) : !history || history.reporting_lines.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada garis pelaporan.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[var(--muted-foreground)]">
                      <th className="py-2 pr-3">Jenis</th>
                      <th className="py-2 pr-3">Atasan</th>
                      <th className="py-2 pr-3">Periode Berlaku</th>
                      <th className="py-2">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.reporting_lines.map((rl) => (
                      <tr key={rl.id} className="border-b border-border/60">
                        <td className="py-2 pr-3">
                          <StatusChip
                            label={rl.line_type === 'solid' ? 'Solid' : 'Dotted'}
                            tone={rl.line_type === 'solid' ? 'success' : 'info'}
                          />
                        </td>
                        <td className="py-2 pr-3 font-medium">
                          {rl.manager_code} — {rl.manager_name}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {rl.effective_from} {rl.effective_to ? `s.d. ${rl.effective_to}` : '— sekarang'}
                        </td>
                        <td className="py-2">{rl.note ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
