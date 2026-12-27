import type { MyPermissionsResponse } from '@/types/domain';

const MONTHS_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

/**
 * Format integer IDR without decimals (e.g., 5400000 -> "Rp5.400.000").
 */
export function formatIDR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  const rounded = Math.trunc(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-Rp${absFormatted}` : `Rp${absFormatted}`;
}

/**
 * Format compact IDR for chart axes (e.g., 21000000 -> "Rp21 jt").
 */
export function formatIDRCompact(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) {
    const jt = amount / 1_000_000;
    const formatted = Number.isInteger(jt) ? jt.toString() : jt.toFixed(1).replace('.', ',');
    return `Rp${formatted} jt`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `Rp${Math.round(amount / 1_000)} rb`;
  }
  return formatIDR(amount);
}

/**
 * Format integer currency amount safely without mixing IDR and non-IDR ISO currencies (e.g. SGD).
 */
export function formatCurrency(
  amount: number | null | undefined,
  currency = 'IDR',
): string {
  const iso = (currency || 'IDR').toUpperCase();
  if (iso === 'IDR') return formatIDR(amount);
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  const rounded = Math.trunc(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-${iso} ${absFormatted}` : `${iso} ${absFormatted}`;
}

/**
 * Format compact currency value for chart axes per ISO currency.
 */
export function formatCurrencyCompact(amount: number, currency = 'IDR'): string {
  const iso = (currency || 'IDR').toUpperCase();
  if (iso === 'IDR') return formatIDRCompact(amount);
  if (Math.abs(amount) >= 1_000_000) {
    const jt = amount / 1_000_000;
    const formatted = Number.isInteger(jt) ? jt.toString() : jt.toFixed(1).replace('.', ',');
    return `${iso} ${formatted} jt`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `${iso} ${Math.round(amount / 1_000)} rb`;
  }
  return formatCurrency(amount, iso);
}

/**
 * Format calendar-only ISO date (YYYY-MM-DD) safely without UTC day shift.
 */
export function formatDateID(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthLabel = MONTHS_SHORT_ID[monthIdx] ?? match[2];
  return `${day} ${monthLabel} ${year}`;
}

/**
 * Format percentage with Indonesian comma decimal or "N/A" when denominator is 0.
 */
export function formatPercent(
  numerator: number,
  denominator: number,
  decimals = 1,
): string {
  if (denominator <= 0) return 'N/A';
  const pct = (numerator / denominator) * 100;
  return `${pct.toFixed(decimals).replace('.', ',')}%`;
}

/**
 * Format an already-computed percentage number using Indonesian comma decimal (e.g., 11.4 -> "11,4%").
 */
export function formatDecimalPercent(
  value: number | null | undefined,
  decimals = 1,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return `${Number(value).toFixed(decimals).replace('.', ',')}%`;
}

const ROLE_DISPLAY_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  group_admin: 'Admin Grup',
  company_admin: 'Admin Perusahaan',
  hr_manager: 'Manajer SDM',
  finance_approver: 'Approver Keuangan',
  department_manager: 'Manajer Departemen',
  viewer: 'Pengamat',
  employee: 'Karyawan',
  employee_self: 'Karyawan',
};

/**
 * Format raw RBAC/membership role codes or legacy fallback strings into clean Indonesian labels.
 */
export function formatDisplayRoleLabel(
  roleName: string | null | undefined,
  effectiveRole: 'admin' | 'employee' = 'employee',
): string {
  const raw = roleName?.trim();
  if (!raw) {
    return effectiveRole === 'admin' ? 'HR Admin' : 'Karyawan';
  }
  const normalizedKey = raw.toLowerCase();
  if (ROLE_DISPLAY_LABELS[normalizedKey]) {
    return ROLE_DISPLAY_LABELS[normalizedKey];
  }
  if (/company admin/i.test(raw) && /legacy|fallback/i.test(raw)) {
    return 'Admin Perusahaan';
  }
  if (/super admin/i.test(raw) && /legacy|fallback/i.test(raw)) {
    return 'Super Admin';
  }
  const cleaned = raw.replace(/\s*\([^)]*(legacy|fallback)[^)]*\)\s*/gi, '').trim();
  if (ROLE_DISPLAY_LABELS[cleaned.toLowerCase()]) {
    return ROLE_DISPLAY_LABELS[cleaned.toLowerCase()];
  }
  return cleaned || (effectiveRole === 'admin' ? 'Admin Perusahaan' : 'Karyawan');
}

/**
 * Resolves the primary display role label scoped to the currently active company.
 * Ensures multi-company role switches update sidebar/settings labels immediately and
 * employee-linked company admins show "Admin Perusahaan" instead of "Karyawan".
 */
export function resolveActiveCompanyRoleLabel(
  perms: MyPermissionsResponse | null | undefined,
  activeCompanyId?: string | null,
  legacyRole: 'admin' | 'employee' = 'employee',
): string {
  const roles = perms?.roles ?? [];
  const scopedRoles = roles.filter((role) => {
    if (role.scope_type === 'global') return true;
    if (activeCompanyId === null) return false;
    if (activeCompanyId === undefined) return true;
    if (activeCompanyId === '') return false;
    if (role.company_id) return role.company_id === activeCompanyId;
    if (role.scope_type === 'company') return role.scope_id === activeCompanyId;
    return true;
  });
  const operationalRoles = scopedRoles.filter((r) => r.role_code !== 'employee_self');

  const bestRole = operationalRoles.reduce<MyPermissionsResponse['roles'][number] | null>(
    (best, current) => {
      if (!best) return current;
      return current.hierarchy_rank > best.hierarchy_rank ? current : best;
    },
    null,
  );

  if (bestRole) {
    const byCode = formatDisplayRoleLabel(bestRole.role_code, legacyRole);
    if (byCode !== bestRole.role_code) {
      return byCode;
    }
    return formatDisplayRoleLabel(bestRole.role_name, legacyRole);
  }

  if (roles.length > 0 && activeCompanyId !== undefined) {
    return 'Karyawan';
  }

  return formatDisplayRoleLabel(undefined, legacyRole);
}

/**
 * Mask synthetic 16-digit NIK for list display (shows last 4 digits only).
 */
export function maskNikDemo(nik: string | null | undefined): string {
  if (!nik) return '—';
  if (nik.length <= 4) return '••••';
  return `${'•'.repeat(nik.length - 4)}${nik.slice(-4)}`;
}

/**
 * Extract up to 2 uppercase initials from full name, ignoring parenthetical
 * annotations (e.g. "(Demo)") and surrounding punctuation without mutating input.
 */
export function getInitials(fullName: string | null | undefined): string {
  if (!fullName) return 'PI';

  const extractTokens = (raw: string): string[] =>
    raw
      .trim()
      .split(/\s+/)
      .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      .filter((token) => /[\p{L}\p{N}]/u.test(token));

  const withoutAnnotations = fullName.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  let parts = extractTokens(withoutAnnotations);

  if (parts.length === 0) {
    parts = extractTokens(fullName);
  }

  if (parts.length === 0) return 'PI';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
