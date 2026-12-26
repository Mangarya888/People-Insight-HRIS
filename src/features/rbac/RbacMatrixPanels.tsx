import * as React from 'react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { roleMatrixSchema } from '@/features/rbac/rbacSchemas';
import { adminUpsertRolePermissions } from '@/features/rbac/rbacService';
import type { RbacOverviewResponse, RbacRole } from '@/types/domain';

interface RbacMatrixPanelsProps {
  mode: 'roles' | 'permissions';
  overview: RbacOverviewResponse;
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

export function RbacMatrixPanels({
  mode,
  overview,
  onChanged,
  onError,
}: RbacMatrixPanelsProps) {
  const [selectedRoleCode, setSelectedRoleCode] = React.useState(
    overview.roles[0]?.code ?? 'hr_manager',
  );
  const [selectedPerms, setSelectedPerms] = React.useState<string[]>([]);
  const [creatingCustom, setCreatingCustom] = React.useState(false);
  const [customCode, setCustomCode] = React.useState('');
  const [customName, setCustomName] = React.useState('');
  const [customRank, setCustomRank] = React.useState('30');
  const [customDesc, setCustomDesc] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [permCategoryFilter, setPermCategoryFilter] = React.useState('all');

  const activeRole: RbacRole | undefined = overview.roles.find(
    (r) => r.code === selectedRoleCode,
  );

  React.useEffect(() => {
    if (activeRole && !creatingCustom) {
      setSelectedPerms(activeRole.permission_codes);
    }
  }, [activeRole, creatingCustom]);

  const categories = Array.from(new Set(overview.permissions.map((p) => p.category)));

  const togglePerm = (code: string) => {
    setSelectedPerms((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const handleSaveMatrix = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = creatingCustom
      ? {
          role_code: customCode,
          role_name: customName,
          description: customDesc,
          hierarchy_rank: Number(customRank),
          permission_codes: selectedPerms,
        }
      : {
          role_code: selectedRoleCode,
          permission_codes: selectedPerms,
        };

    const parsed = roleMatrixSchema.safeParse(payload);
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Data role atau izin tidak valid.');
      return;
    }

    setSaving(true);
    try {
      await adminUpsertRolePermissions(parsed.data);
      if (creatingCustom) {
        setCreatingCustom(false);
        setSelectedRoleCode(parsed.data.role_code.toLowerCase());
        setCustomCode('');
        setCustomName('');
        setCustomDesc('');
      }
      await onChanged('Matriks izin role berhasil diperbarui dan dicatat di audit log.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui matriks role.');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'permissions') {
    const filteredPerms =
      permCategoryFilter === 'all'
        ? overview.permissions
        : overview.permissions.filter((p) => p.category === permCategoryFilter);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-white p-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Katalog Permission Modular
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Seluruh izin dievaluasi di PostgreSQL melalui has_permission() dan dilindungi dari ekspansi hak akses.
            </p>
          </div>
          <select
            id="rbac-perm-category-filter"
            name="rbac_permission_category_filter"
            aria-label="Filter kategori permission"
            value={permCategoryFilter}
            onChange={(e) => setPermCategoryFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-border bg-white px-3 text-xs"
          >
            <option value="all">Semua kategori ({overview.permissions.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        <div className="rounded-[12px] border border-border bg-white p-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[var(--muted-foreground)]">
                <th className="py-2 pr-3">Kode Permission</th>
                <th className="py-2 pr-3">Kategori</th>
                <th className="py-2 pr-3">Nama</th>
                <th className="py-2 pr-3">Deskripsi</th>
                <th className="py-2">Sifat Delegasi</th>
              </tr>
            </thead>
            <tbody>
              {filteredPerms.map((p) => (
                <tr key={p.id} className="border-b border-border/60">
                  <td className="py-2 pr-3 font-mono font-medium">{p.code}</td>
                  <td className="py-2 pr-3">{p.category}</td>
                  <td className="py-2 pr-3 font-medium">{p.name}</td>
                  <td className="py-2 pr-3 text-[var(--muted-foreground)]">{p.description}</td>
                  <td className="py-2">
                    <StatusChip
                      label={p.is_sensitive_delegation ? 'Sensitif / Terbatas' : 'Dapat Didelegasikan'}
                      tone={p.is_sensitive_delegation ? 'warning' : 'neutral'}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-3 rounded-[12px] border border-border bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Daftar Role</h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setCreatingCustom((v) => !v);
              if (!creatingCustom) setSelectedPerms([]);
            }}
          >
            {creatingCustom ? 'Pilih Role Ada' : '+ Role Kustom'}
          </Button>
        </div>

        <div className="space-y-2">
          {overview.roles.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setCreatingCustom(false);
                setSelectedRoleCode(r.code);
              }}
              className={`w-full rounded-[8px] border p-3 text-left transition-colors ${
                !creatingCustom && selectedRoleCode === r.code
                  ? 'border-primary bg-accent/60'
                  : 'border-border bg-white hover:bg-secondary/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{r.name}</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    Rank {r.hierarchy_rank}
                  </span>
                  <StatusChip
                    label={r.is_system ? 'Sistem' : 'Kustom'}
                    tone={r.is_system ? 'info' : 'neutral'}
                  />
                </div>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                {r.code} · {r.permission_codes.length} izin
              </p>
              {r.description && (
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">{r.description}</p>
              )}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSaveMatrix}
        className="space-y-4 rounded-[12px] border border-border bg-white p-4 lg:col-span-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {creatingCustom
                ? 'Buat Role Kustom Baru'
                : `Matriks Izin: ${activeRole?.name ?? selectedRoleCode}`}
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Centang izin yang diberikan kepada role ini. Perubahan otomatis masuk ke rbac_audit_logs.
            </p>
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Matriks Izin'}
          </Button>
        </div>

        {creatingCustom && (
          <div className="grid grid-cols-1 gap-3 rounded-[8px] border border-border bg-secondary/50 p-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rbac-new-role-code" className="mb-1 block text-xs font-medium">
                Kode Role *
              </label>
              <Input
                id="rbac-new-role-code"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="payroll_auditor"
              />
            </div>
            <div>
              <label htmlFor="rbac-new-role-name" className="mb-1 block text-xs font-medium">
                Nama Role *
              </label>
              <Input
                id="rbac-new-role-name"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Auditor Payroll"
              />
            </div>
            <div>
              <label htmlFor="rbac-new-role-rank" className="mb-1 block text-xs font-medium">
                Rank Hierarki (1–99) *
              </label>
              <Input
                id="rbac-new-role-rank"
                type="number"
                min={1}
                max={99}
                value={customRank}
                onChange={(e) => setCustomRank(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rbac-new-role-desc" className="mb-1 block text-xs font-medium">
                Deskripsi
              </label>
              <Input
                id="rbac-new-role-desc"
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {categories.map((cat) => (
            <div key={cat} className="rounded-[8px] border border-border p-3">
              <p className="mb-2 text-xs font-semibold text-foreground">{cat}</p>
              <div className="space-y-1.5">
                {overview.permissions
                  .filter((p) => p.category === cat)
                  .map((p) => (
                    <label key={p.id} className="flex items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedPerms.includes(p.code)}
                        onChange={() => togglePerm(p.code)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-mono font-medium">{p.code}</span>
                        <span className="block text-[11px] text-[var(--muted-foreground)]">
                          {p.name}
                        </span>
                      </span>
                    </label>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}
