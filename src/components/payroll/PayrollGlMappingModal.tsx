import * as React from 'react';
import { Pencil, Save } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  getPayrollGlMappings,
  GL_CATEGORIES_IDR,
  GL_CATEGORIES_SGD,
  GL_CATEGORY_LABELS,
  upsertPayrollGlMapping,
  type GlLineCategory,
  type GlNormalSide,
  type PayrollGlMapping,
} from '@/services/payrollGlService';

export interface PayrollGlMappingModalProps {
  open: boolean;
  companyId: string | null;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}

function defaultSideForCategory(category: GlLineCategory): GlNormalSide {
  if (
    category === 'base_salary' ||
    category === 'allowance' ||
    category === 'overtime' ||
    category === 'custom_earning' ||
    category === 'bpjs_company' ||
    category === 'cpf_company'
  ) {
    return 'debit';
  }
  return 'credit';
}

export function PayrollGlMappingModal({
  open,
  companyId,
  currency,
  onClose,
  onSaved,
}: PayrollGlMappingModalProps) {
  const isSgd = currency.toUpperCase() === 'SGD';
  const categoryOptions = isSgd ? GL_CATEGORIES_SGD : GL_CATEGORIES_IDR;

  const [mappings, setMappings] = React.useState<PayrollGlMapping[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [lineCategory, setLineCategory] = React.useState<GlLineCategory>('base_salary');
  const [componentCode, setComponentCode] = React.useState('*');
  const [accountCode, setAccountCode] = React.useState('');
  const [accountName, setAccountName] = React.useState('');
  const [normalSide, setNormalSide] = React.useState<GlNormalSide>('debit');

  const loadMappings = React.useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await getPayrollGlMappings(companyId);
      setMappings(rows);
      if (rows.length > 0) {
        const first = rows[0];
        setLineCategory(first.line_category);
        setComponentCode(first.component_code);
        setAccountCode(first.account_code);
        setAccountName(first.account_name);
        setNormalSide(first.normal_side);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat pemetaan akun GL.');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  React.useEffect(() => {
    if (!open || !companyId) return;
    void loadMappings();
  }, [open, companyId, loadMappings]);

  const handleSelectRow = (row: PayrollGlMapping) => {
    setErrorMsg(null);
    setLineCategory(row.line_category);
    setComponentCode(row.component_code);
    setAccountCode(row.account_code);
    setAccountName(row.account_name);
    setNormalSide(row.normal_side);
  };

  const handleCategoryChange = (nextCategory: GlLineCategory) => {
    setLineCategory(nextCategory);
    const existing = mappings.find(
      (m) => m.line_category === nextCategory && m.component_code === '*',
    );
    if (existing) {
      setComponentCode(existing.component_code);
      setAccountCode(existing.account_code);
      setAccountName(existing.account_name);
      setNormalSide(existing.normal_side);
    } else {
      setComponentCode('*');
      setNormalSide(defaultSideForCategory(nextCategory));
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!companyId) return;

    const trimmedCode = accountCode.trim().toUpperCase();
    const trimmedName = accountName.trim();
    const trimmedComp = componentCode.trim().toUpperCase() || '*';

    if (trimmedCode.length < 2 || trimmedCode.length > 30) {
      setErrorMsg('Kode akun GL wajib diisi (2–30 karakter).');
      return;
    }
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setErrorMsg('Nama akun GL wajib diisi (2–120 karakter).');
      return;
    }
    if (trimmedComp.length > 40) {
      setErrorMsg('Kode komponen maksimal 40 karakter.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await upsertPayrollGlMapping({
        companyId,
        lineCategory,
        componentCode: trimmedComp,
        accountCode: trimmedCode,
        accountName: trimmedName,
        normalSide,
      });
      const updated = await getPayrollGlMappings(companyId);
      setMappings(updated);
      onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pemetaan akun GL.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pemetaan Akun Jurnal (GL)"
      subtitle={`Atur kode dan nama akun Chart of Accounts (${currency.toUpperCase()}) yang digunakan saat ekspor jurnal payroll.`}
      size="2xl"
      closeDisabled={saving}
    >
      <div className="space-y-4">
        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-[10px] border border-border bg-secondary/25 p-4 space-y-3"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Ubah atau Tambah Pemetaan Akun
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="gl-map-category"
                className="block text-xs font-medium text-foreground"
              >
                Kategori Baris Payroll
              </label>
              <select
                id="gl-map-category"
                name="line_category"
                value={lineCategory}
                onChange={(e) => handleCategoryChange(e.target.value as GlLineCategory)}
                className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-[16px] md:text-sm text-foreground"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {GL_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gl-map-component-code"
                className="block text-xs font-medium text-foreground"
              >
                Kode Komponen (* untuk default)
              </label>
              <Input
                id="gl-map-component-code"
                name="component_code"
                value={componentCode}
                onChange={(e) => setComponentCode(e.target.value)}
                placeholder="* atau kode komponen kustom"
                className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gl-map-account-code"
                className="block text-xs font-medium text-foreground"
              >
                Kode Akun GL
              </label>
              <Input
                id="gl-map-account-code"
                name="account_code"
                value={accountCode}
                onChange={(e) => setAccountCode(e.target.value)}
                placeholder="mis. 5101 atau 2101"
                className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gl-map-normal-side"
                className="block text-xs font-medium text-foreground"
              >
                Sisi Normal
              </label>
              <select
                id="gl-map-normal-side"
                name="normal_side"
                value={normalSide}
                onChange={(e) => setNormalSide(e.target.value as GlNormalSide)}
                className="min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-input bg-card px-3 text-[16px] md:text-sm text-foreground"
              >
                <option value="debit">Debit (Beban)</option>
                <option value="credit">Kredit (Utang / Potongan)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="gl-map-account-name"
              className="block text-xs font-medium text-foreground"
            >
              Nama Akun GL
            </label>
            <Input
              id="gl-map-account-name"
              name="account_name"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="mis. Beban Gaji Pokok atau Salaries Expense"
              className="min-h-[44px] md:min-h-[40px] text-[16px] md:text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
              Tutup
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? 'Menyimpan…' : 'Simpan Pemetaan'}
            </Button>
          </div>
        </form>

        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-secondary/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground">
            Daftar Pemetaan Akun Aktif ({mappings.length})
          </div>
          {loading ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              Memuat daftar pemetaan akun GL…
            </div>
          ) : mappings.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              Belum ada pemetaan akun GL tersimpan untuk perusahaan ini.
            </div>
          ) : (
            <div className="max-h-[280px] overflow-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-secondary/30 text-muted-foreground">
                    <th className="px-3.5 py-2.5 font-medium">Kategori</th>
                    <th className="px-3.5 py-2.5 font-medium">Komp.</th>
                    <th className="px-3.5 py-2.5 font-medium">Kode Akun</th>
                    <th className="px-3.5 py-2.5 font-medium">Nama Akun</th>
                    <th className="px-3.5 py-2.5 font-medium">Sisi</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {mappings.map((row) => (
                    <tr key={row.id} className="hover:bg-secondary/30">
                      <td className="px-3.5 py-2 font-medium text-foreground">
                        {GL_CATEGORY_LABELS[row.line_category] ?? row.line_category}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-muted-foreground">
                        {row.component_code}
                      </td>
                      <td className="px-3.5 py-2 font-mono font-semibold text-foreground">
                        {row.account_code}
                      </td>
                      <td className="px-3.5 py-2 text-foreground">{row.account_name}</td>
                      <td className="px-3.5 py-2">
                        <StatusChip
                          variant="subtle"
                          tone={row.normal_side === 'debit' ? 'info' : 'neutral'}
                          label={row.normal_side === 'debit' ? 'Debit' : 'Kredit'}
                        />
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSelectRow(row)}
                          aria-label={`Edit pemetaan ${row.account_code} ${row.account_name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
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
    </Modal>
  );
}
