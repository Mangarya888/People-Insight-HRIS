import * as React from 'react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import {
  permissionDelegationSchema,
  userRoleAssignmentSchema,
} from '@/features/rbac/rbacSchemas';
import {
  adminAssignUserRole,
  adminRevokePermissionDelegation,
  managePermissionDelegation,
  updatePermissionDelegation,
} from '@/features/rbac/rbacService';
import { getTodayWitaISO } from '@/lib/geo';
import type {
  OrganizationTreeResponse,
  PermissionDelegationRow,
  RbacOverviewResponse,
  RbacScopeType,
} from '@/types/domain';

interface RbacAssignmentDelegationPanelsProps {
  mode: 'assignments' | 'delegations';
  overview: RbacOverviewResponse;
  orgTree: OrganizationTreeResponse | null;
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

export function RbacAssignmentDelegationPanels({
  mode,
  overview,
  orgTree,
  onChanged,
  onError,
}: RbacAssignmentDelegationPanelsProps) {
  const { companies } = useAuth();
  const todayWita = getTodayWitaISO();
  const [saving, setSaving] = React.useState(false);

  // User Role Assignment state
  const [userSearch, setUserSearch] = React.useState('');
  const [assignProfileId, setAssignProfileId] = React.useState('');
  const [assignRoleCode, setAssignRoleCode] = React.useState('department_manager');
  const [assignScopeType, setAssignScopeType] = React.useState<RbacScopeType>('department');
  const [assignScopeId, setAssignScopeId] = React.useState('');
  const [assignFrom, setAssignFrom] = React.useState(todayWita);
  const [assignTo, setAssignTo] = React.useState('');
  const [assignNote, setAssignNote] = React.useState('');

  // Delegation state (supports Create + Edit)
  const [editingDelegationId, setEditingDelegationId] = React.useState<string | null>(null);
  const [delegatorId, setDelegatorId] = React.useState('');
  const [delegateId, setDelegateId] = React.useState('');
  const [delScopeType, setDelScopeType] = React.useState<RbacScopeType>('department');
  const [delScopeId, setDelScopeId] = React.useState('');
  const [delPerms, setDelPerms] = React.useState<string[]>(['leave.approve']);
  const [delFrom, setDelFrom] = React.useState(`${todayWita}T08:00`);
  const [delUntil, setDelUntil] = React.useState(`${todayWita}T17:00`);
  const [delReason, setDelReason] = React.useState('');

  const filteredUsers = overview.users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    return (
      !q ||
      u.display_name.toLowerCase().includes(q) ||
      (u.employee_code ?? '').toLowerCase().includes(q)
    );
  });

  const renderScopeOptions = (scopeType: RbacScopeType) => {
    if (scopeType === 'company') {
      return (companies ?? []).map((c) => (
        <option key={c.id} value={c.id}>{c.code} — {c.display_name}</option>
      ));
    }
    if (scopeType === 'business_unit') {
      return (orgTree?.business_units ?? []).map((bu) => (
        <option key={bu.id} value={bu.id}>{bu.code} — {bu.name}</option>
      ));
    }
    if (scopeType === 'department') {
      return (orgTree?.departments ?? []).map((d) => (
        <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
      ));
    }
    if (scopeType === 'branch') {
      return (orgTree?.branches ?? []).map((b) => (
        <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
      ));
    }
    return null;
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = userRoleAssignmentSchema.safeParse({
      profile_id: assignProfileId,
      role_code: assignRoleCode,
      scope_type: assignScopeType,
      scope_id: assignScopeType === 'global' ? null : assignScopeId || null,
      effective_from: assignFrom,
      effective_to: assignTo || null,
      note: assignNote,
      is_active: true,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data penugasan role tidak valid.');
      return;
    }

    setSaving(true);
    try {
      await adminAssignUserRole(parsed.data);
      setAssignNote('');
      await onChanged('Penugasan role berhasil ditetapkan dan dicatat di audit log.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menetapkan role pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAssignment = async (rowId: string, currentActive: boolean, profileId: string, roleCode: string, scopeType: RbacScopeType, scopeId: string | null, effectiveFrom: string, effectiveTo: string | null) => {
    setSaving(true);
    try {
      await adminAssignUserRole({
        id: rowId,
        profile_id: profileId,
        role_code: roleCode,
        scope_type: scopeType,
        scope_id: scopeId,
        effective_from: effectiveFrom,
        effective_to: effectiveTo,
        is_active: !currentActive,
      });
      await onChanged('Status penugasan role berhasil diperbarui.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui status penugasan.');
    } finally {
      setSaving(false);
    }
  };

  const startEditDelegation = (d: PermissionDelegationRow) => {
    setEditingDelegationId(d.id);
    setDelegatorId(d.delegator_profile_id);
    setDelegateId(d.delegate_profile_id);
    setDelScopeType(d.scope_type);
    setDelScopeId(d.scope_id ?? '');
    setDelPerms(d.delegated_permissions);
    setDelFrom(d.valid_from.slice(0, 16));
    setDelUntil(d.valid_until.slice(0, 16));
    setDelReason(d.reason);
  };

  const cancelEditDelegation = () => {
    setEditingDelegationId(null);
    setDelReason('');
  };

  const handleDelegationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = permissionDelegationSchema.safeParse({
      delegator_profile_id: delegatorId,
      delegate_profile_id: delegateId,
      delegated_permissions: delPerms,
      scope_type: delScopeType,
      scope_id: delScopeType === 'global' ? null : delScopeId || null,
      valid_from: new Date(delFrom).toISOString(),
      valid_until: new Date(delUntil).toISOString(),
      reason: delReason,
      allow_sensitive_delegation: false,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data delegasi tidak valid.');
      return;
    }

    setSaving(true);
    try {
      if (editingDelegationId) {
        await updatePermissionDelegation({
          delegation_id: editingDelegationId,
          delegated_permissions: parsed.data.delegated_permissions,
          scope_type: parsed.data.scope_type,
          scope_id: parsed.data.scope_id,
          valid_from: parsed.data.valid_from,
          valid_until: parsed.data.valid_until,
          reason: parsed.data.reason,
        });
        setEditingDelegationId(null);
        setDelReason('');
        await onChanged('Delegasi sementara berhasil diperbarui.');
      } else {
        await managePermissionDelegation(parsed.data);
        setDelReason('');
        await onChanged('Delegasi sementara berhasil dibuat.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan delegasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async (delegationId: string) => {
    setSaving(true);
    try {
      await adminRevokePermissionDelegation(delegationId, 'Dicabut oleh pengelola akses');
      await onChanged('Delegasi berhasil dicabut dan akses langsung dinonaktifkan.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal mencabut delegasi.');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'assignments') {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form onSubmit={handleAssignSubmit} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-foreground">
            Tetapkan Role Pengguna
          </h3>
          <div>
            <label htmlFor="ura-user-search" className="mb-1 block text-xs font-medium">Cari Pengguna</label>
            <Input
              id="ura-user-search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Nama atau kode karyawan..."
            />
          </div>
          <div>
            <label htmlFor="ura-profile" className="mb-1 block text-xs font-medium">Akun Pengguna *</label>
            <select
              id="ura-profile"
              name="ura_profile"
              value={assignProfileId}
              onChange={(e) => setAssignProfileId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Pilih pengguna</option>
              {filteredUsers.map((u) => (
                <option key={u.profile_id} value={u.profile_id}>
                  {u.employee_code ? `${u.employee_code} — ` : ''}{u.display_name} ({u.base_role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ura-role" className="mb-1 block text-xs font-medium">Role RBAC *</label>
            <select
              id="ura-role"
              name="ura_role"
              value={assignRoleCode}
              onChange={(e) => setAssignRoleCode(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              {overview.roles.filter((r) => r.is_active).map((r) => (
                <option key={r.id} value={r.code}>
                  {r.name} (Rank {r.hierarchy_rank})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ura-scope-type" className="mb-1 block text-xs font-medium">Tipe Scope *</label>
            <select
              id="ura-scope-type"
              name="ura_scope_type"
              value={assignScopeType}
              onChange={(e) => {
                setAssignScopeType(e.target.value as RbacScopeType);
                setAssignScopeId('');
              }}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="global">Global (Seluruh Organisasi)</option>
              <option value="company">Perusahaan (Seluruh Entitas Aktif)</option>
              <option value="business_unit">Unit Bisnis (termasuk departemen di dalamnya)</option>
              <option value="department">Departemen (termasuk sub-departemen)</option>
              <option value="branch">Cabang (terisolasi per cabang)</option>
            </select>
          </div>
          {assignScopeType !== 'global' && (
            <div>
              <label htmlFor="ura-scope-id" className="mb-1 block text-xs font-medium">Entitas Scope *</label>
              <select
                id="ura-scope-id"
                name="ura_scope_id"
                value={assignScopeId}
                onChange={(e) => setAssignScopeId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
              >
                <option value="">Pilih entitas scope</option>
                {renderScopeOptions(assignScopeType)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="ura-from" className="mb-1 block text-xs font-medium">Berlaku Dari *</label>
              <Input id="ura-from" type="date" value={assignFrom} onChange={(e) => setAssignFrom(e.target.value)} />
            </div>
            <div>
              <label htmlFor="ura-to" className="mb-1 block text-xs font-medium">Sampai (Opsional)</label>
              <Input id="ura-to" type="date" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="ura-note" className="mb-1 block text-xs font-medium">Catatan</label>
            <Input id="ura-note" value={assignNote} onChange={(e) => setAssignNote(e.target.value)} />
          </div>
          <Button type="submit" size="sm" disabled={saving}>Simpan Penugasan Role</Button>
        </form>

        <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-foreground">
            Riwayat & Penugasan Role Aktif
          </h3>
          {overview.assignments.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--muted-foreground)]">
              Belum ada penugasan role eksplisit. Admin lama tetap berjalan menggunakan legacy super_admin fallback hingga penugasan dibuat.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[var(--muted-foreground)]">
                    <th className="py-2 pr-3">Pengguna</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Scope</th>
                    <th className="py-2 pr-3">Periode</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.assignments.map((a) => (
                    <tr key={a.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-medium">
                        {a.employee_code ? `${a.employee_code} · ` : ''}{a.display_name}
                      </td>
                      <td className="py-2 pr-3">{a.role_name}</td>
                      <td className="py-2 pr-3">{a.scope_label}</td>
                      <td className="py-2 pr-3 font-mono">
                        {a.effective_from} {a.effective_to ? `s.d. ${a.effective_to}` : '—'}
                      </td>
                      <td className="py-2 pr-3">
                        <StatusChip label={a.is_active ? 'Aktif' : 'Nonaktif'} tone={a.is_active ? 'success' : 'neutral'} />
                      </td>
                      <td className="py-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={saving}
                          onClick={() =>
                            void handleToggleAssignment(
                              a.id,
                              a.is_active,
                              a.profile_id,
                              a.role_code,
                              a.scope_type,
                              a.scope_id,
                              a.effective_from,
                              a.effective_to,
                            )
                          }
                        >
                          {a.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </Button>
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
      <form onSubmit={handleDelegationSubmit} className="space-y-3 rounded-[12px] border border-border bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            {editingDelegationId ? 'Ubah Delegasi Sementara' : 'Buat Delegasi Sementara'}
          </h3>
          {editingDelegationId ? (
            <button
              type="button"
              onClick={cancelEditDelegation}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Batal ubah
            </button>
          ) : null}
        </div>
        <p className="text-xs text-[var(--muted-foreground)]">
          Hanya izin langsung yang dimiliki delegator pada scope terkait yang dapat didelegasikan. Re-delegation dan izin sensitif diblokir otomatis.
        </p>
        <div>
          <label htmlFor="del-from-user" className="mb-1 block text-xs font-medium">Pemberi Delegasi (Delegator) *</label>
          <select
            id="del-from-user"
            name="del_from_user"
            value={delegatorId}
            disabled={Boolean(editingDelegationId)}
            onChange={(e) => setDelegatorId(e.target.value)}
            className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm disabled:opacity-60"
          >
            <option value="">Pilih pemberi delegasi</option>
            {overview.users.map((u) => (
              <option key={u.profile_id} value={u.profile_id}>
                {u.employee_code ? `${u.employee_code} — ` : ''}{u.display_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="del-to-user" className="mb-1 block text-xs font-medium">Penerima Delegasi (Delegate) *</label>
          <select
            id="del-to-user"
            name="del_to_user"
            value={delegateId}
            disabled={Boolean(editingDelegationId)}
            onChange={(e) => setDelegateId(e.target.value)}
            className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm disabled:opacity-60"
          >
            <option value="">Pilih penerima delegasi</option>
            {overview.users
              .filter((u) => u.profile_id !== delegatorId)
              .map((u) => (
                <option key={u.profile_id} value={u.profile_id}>
                  {u.employee_code ? `${u.employee_code} — ` : ''}{u.display_name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label htmlFor="del-scope-type" className="mb-1 block text-xs font-medium">Tipe Scope *</label>
          <select
            id="del-scope-type"
            name="del_scope_type"
            value={delScopeType}
            onChange={(e) => {
              setDelScopeType(e.target.value as RbacScopeType);
              setDelScopeId('');
            }}
            className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
          >
            <option value="global">Global</option>
            <option value="company">Perusahaan</option>
            <option value="business_unit">Unit Bisnis</option>
            <option value="department">Departemen</option>
            <option value="branch">Cabang</option>
          </select>
        </div>
        {delScopeType !== 'global' && (
          <div>
            <label htmlFor="del-scope-id" className="mb-1 block text-xs font-medium">Entitas Scope *</label>
            <select
              id="del-scope-id"
              name="del_scope_id"
              value={delScopeId}
              onChange={(e) => setDelScopeId(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm"
            >
              <option value="">Pilih entitas</option>
              {renderScopeOptions(delScopeType)}
            </select>
          </div>
        )}
        <div>
          <p className="mb-1 text-xs font-medium">Izin Didelegasikan *</p>
          <div className="max-h-36 space-y-1 overflow-y-auto rounded-[8px] border border-border p-2">
            {overview.permissions
              .filter((p) => !p.is_sensitive_delegation)
              .map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={delPerms.includes(p.code)}
                    onChange={() =>
                      setDelPerms((prev) =>
                        prev.includes(p.code) ? prev.filter((c) => c !== p.code) : [...prev, p.code],
                      )
                    }
                  />
                  <span className="font-mono">{p.code}</span>
                </label>
              ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="del-valid-from" className="mb-1 block text-xs font-medium">Mulai *</label>
            <Input id="del-valid-from" type="datetime-local" value={delFrom} onChange={(e) => setDelFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="del-valid-until" className="mb-1 block text-xs font-medium">Berakhir *</label>
            <Input id="del-valid-until" type="datetime-local" value={delUntil} onChange={(e) => setDelUntil(e.target.value)} />
          </div>
        </div>
        <div>
          <label htmlFor="del-reason" className="mb-1 block text-xs font-medium">Alasan Delegasi *</label>
          <Input id="del-reason" value={delReason} onChange={(e) => setDelReason(e.target.value)} placeholder="Contoh: Pengganti sementara selama cuti" />
        </div>
        <Button type="submit" size="sm" disabled={saving}>
          {editingDelegationId ? 'Simpan Perubahan Delegasi' : 'Buat Delegasi'}
        </Button>
      </form>

      <div className="rounded-[12px] border border-border bg-white p-4 lg:col-span-2">
        <h3 className="text-sm font-semibold text-foreground">Daftar Delegasi Izin</h3>
        {overview.delegations.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--muted-foreground)]">Belum ada catatan delegasi.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3">Delegator → Penerima</th>
                  <th className="py-2 pr-3">Izin</th>
                  <th className="py-2 pr-3">Berlaku</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {overview.delegations.map((d) => {
                  const isRevoked = Boolean(d.revoked_at);
                  const isExpired = !isRevoked && new Date(d.valid_until).getTime() < Date.now();
                  return (
                    <tr key={d.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-medium">
                        {d.delegator_name} → {d.delegate_name}
                        <span className="block text-[11px] font-normal text-[var(--muted-foreground)]">
                          Scope: {d.scope_type} · {d.reason}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono">{d.delegated_permissions.join(', ')}</td>
                      <td className="py-2 pr-3 font-mono">
                        {d.valid_from.slice(0, 16)} s.d. {d.valid_until.slice(0, 16)}
                      </td>
                      <td className="py-2 pr-3">
                        <StatusChip
                          label={isRevoked ? 'Dicabut' : isExpired ? 'Kedaluwarsa' : 'Aktif'}
                          tone={isRevoked ? 'danger' : isExpired ? 'neutral' : 'success'}
                        />
                      </td>
                      <td className="py-2">
                        {!isRevoked && (
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={saving}
                              onClick={() => startEditDelegation(d)}
                            >
                              Ubah
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={saving}
                              onClick={() => void handleRevoke(d.id)}
                            >
                              Cabut
                            </Button>
                          </div>
                        )}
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
