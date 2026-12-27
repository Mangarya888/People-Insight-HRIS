import type { AccrualMethod, RoundingMode } from '@/types/domain';

const ACCRUAL_METHOD_LABELS: Record<string, string> = {
  upfront_annual: 'Kuota Penuh Awal Tahun',
  monthly_pro_rata: 'Akrual Prorata Bulanan',
  monthly_accrual: 'Akrual Bulanan',
  none: 'Tanpa Akrual Otomatis',
};

const ROUNDING_MODE_LABELS: Record<string, string> = {
  half_up_2dp: 'Standar (2 Desimal)',
  half_day_floor: 'Bawah Setengah Hari (0,5)',
  half_day_nearest: 'Terdekat Setengah Hari (0,5)',
};

const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  permanent: 'Tetap',
  contract: 'Kontrak',
  intern: 'Magang',
  probation: 'Probation',
};

export function formatAccrualMethodLabel(method?: AccrualMethod | string | null): string {
  if (!method) return '—';
  return ACCRUAL_METHOD_LABELS[method] ?? method;
}

export function formatRoundingModeLabel(mode?: RoundingMode | string | null): string {
  if (!mode) return '—';
  return ROUNDING_MODE_LABELS[mode] ?? mode;
}

export function formatEmploymentTypeLabel(type?: string | null): string {
  if (!type) return '—';
  return EMPLOYMENT_TYPE_LABELS[type] ?? type;
}
