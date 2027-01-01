import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type { CompanyHoliday } from '@/types/domain';

export interface HolidayPresetItem {
  holiday_date: string;
  name: string;
  is_active?: boolean;
}

export function getIndonesiaHolidayPreset(year: number): HolidayPresetItem[] {
  const y = String(year);
  if (year === 2026) {
    return [
      { holiday_date: '2026-01-01', name: 'Tahun Baru 2026 Masehi' },
      { holiday_date: '2026-01-16', name: 'Isra Mikraj Nabi Muhammad SAW' },
      { holiday_date: '2026-02-17', name: 'Tahun Baru Imlek 2577 Kongzili' },
      { holiday_date: '2026-03-19', name: 'Hari Suci Nyepi (Tahun Baru Saka 1948)' },
      { holiday_date: '2026-03-21', name: 'Hari Raya Idul Fitri 1447 H (Hari 1)' },
      { holiday_date: '2026-03-22', name: 'Hari Raya Idul Fitri 1447 H (Hari 2)' },
      { holiday_date: '2026-04-03', name: 'Wafat Yesus Kristus' },
      { holiday_date: '2026-05-01', name: 'Hari Buruh Internasional' },
      { holiday_date: '2026-05-14', name: 'Kenaikan Yesus Kristus' },
      { holiday_date: '2026-05-27', name: 'Hari Raya Idul Adha 1447 H' },
      { holiday_date: '2026-05-31', name: 'Hari Raya Waisak 2570 BE' },
      { holiday_date: '2026-06-01', name: 'Hari Lahir Pancasila' },
      { holiday_date: '2026-06-16', name: 'Tahun Baru Islam 1448 H' },
      { holiday_date: '2026-08-17', name: 'Hari Kemerdekaan Republik Indonesia' },
      { holiday_date: '2026-08-25', name: 'Maulid Nabi Muhammad SAW' },
      { holiday_date: '2026-12-25', name: 'Hari Raya Natal' },
    ];
  }
  if (year === 2027) {
    return [
      { holiday_date: '2027-01-01', name: 'Tahun Baru 2027 Masehi' },
      { holiday_date: '2027-01-05', name: 'Isra Mikraj Nabi Muhammad SAW' },
      { holiday_date: '2027-02-06', name: 'Tahun Baru Imlek 2578 Kongzili' },
      { holiday_date: '2027-03-09', name: 'Hari Suci Nyepi (Tahun Baru Saka 1949)' },
      { holiday_date: '2027-03-10', name: 'Hari Raya Idul Fitri 1448 H (Hari 1)' },
      { holiday_date: '2027-03-11', name: 'Hari Raya Idul Fitri 1448 H (Hari 2)' },
      { holiday_date: '2027-03-26', name: 'Wafat Yesus Kristus' },
      { holiday_date: '2027-05-01', name: 'Hari Buruh Internasional' },
      { holiday_date: '2027-05-06', name: 'Kenaikan Yesus Kristus' },
      { holiday_date: '2027-05-17', name: 'Hari Raya Idul Adha 1448 H' },
      { holiday_date: '2027-05-20', name: 'Hari Raya Waisak 2571 BE' },
      { holiday_date: '2027-06-01', name: 'Hari Lahir Pancasila' },
      { holiday_date: '2027-06-06', name: 'Tahun Baru Islam 1449 H' },
      { holiday_date: '2027-08-15', name: 'Maulid Nabi Muhammad SAW' },
      { holiday_date: '2027-08-17', name: 'Hari Kemerdekaan Republik Indonesia' },
      { holiday_date: '2027-12-25', name: 'Hari Raya Natal' },
    ];
  }
  return [
    { holiday_date: `${y}-01-01`, name: `Tahun Baru ${y} Masehi` },
    { holiday_date: `${y}-05-01`, name: 'Hari Buruh Internasional' },
    { holiday_date: `${y}-06-01`, name: 'Hari Lahir Pancasila' },
    { holiday_date: `${y}-08-17`, name: 'Hari Kemerdekaan Republik Indonesia' },
    { holiday_date: `${y}-12-25`, name: 'Hari Raya Natal' },
  ];
}

export function getSingaporeHolidayPreset(year: number): HolidayPresetItem[] {
  const y = String(year);
  if (year === 2026) {
    return [
      { holiday_date: '2026-01-01', name: "New Year's Day" },
      { holiday_date: '2026-02-17', name: 'Chinese New Year (Day 1)' },
      { holiday_date: '2026-02-18', name: 'Chinese New Year (Day 2)' },
      { holiday_date: '2026-03-21', name: 'Hari Raya Puasa' },
      { holiday_date: '2026-04-03', name: 'Good Friday' },
      { holiday_date: '2026-05-01', name: 'Labour Day' },
      { holiday_date: '2026-05-27', name: 'Hari Raya Haji' },
      { holiday_date: '2026-05-31', name: 'Vesak Day' },
      { holiday_date: '2026-08-09', name: 'National Day (Singapore)' },
      { holiday_date: '2026-11-08', name: 'Deepavali' },
      { holiday_date: '2026-12-25', name: 'Christmas Day' },
    ];
  }
  if (year === 2027) {
    return [
      { holiday_date: '2027-01-01', name: "New Year's Day" },
      { holiday_date: '2027-02-06', name: 'Chinese New Year (Day 1)' },
      { holiday_date: '2027-02-07', name: 'Chinese New Year (Day 2)' },
      { holiday_date: '2027-03-10', name: 'Hari Raya Puasa' },
      { holiday_date: '2027-03-26', name: 'Good Friday' },
      { holiday_date: '2027-05-01', name: 'Labour Day' },
      { holiday_date: '2027-05-17', name: 'Hari Raya Haji' },
      { holiday_date: '2027-05-20', name: 'Vesak Day' },
      { holiday_date: '2027-08-09', name: 'National Day (Singapore)' },
      { holiday_date: '2027-10-28', name: 'Deepavali' },
      { holiday_date: '2027-12-25', name: 'Christmas Day' },
    ];
  }
  return [
    { holiday_date: `${y}-01-01`, name: "New Year's Day" },
    { holiday_date: `${y}-05-01`, name: 'Labour Day' },
    { holiday_date: `${y}-08-09`, name: 'National Day (Singapore)' },
    { holiday_date: `${y}-12-25`, name: 'Christmas Day' },
  ];
}

export async function listCompanyHolidays(options?: {
  year?: number | null;
  onlyActive?: boolean;
  dateIso?: string | null;
}): Promise<CompanyHoliday[]> {
  const resource = `company_holidays:${options?.dateIso?.slice(0, 10) ?? ''}:${options?.year ?? ''}:${options?.onlyActive ? '1' : '0'}`;
  const cacheKey = buildQueryCacheKey(null, resource);
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    let query = client
      .from('company_holidays')
      .select('id, company_id, holiday_date, name, is_active, created_at')
      .order('holiday_date', { ascending: true });

    if (options?.dateIso) {
      query = query.eq('holiday_date', options.dateIso.slice(0, 10));
    } else if (options?.year) {
      query = query
        .gte('holiday_date', `${options.year}-01-01`)
        .lte('holiday_date', `${options.year}-12-31`);
    }

    if (options?.onlyActive) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as CompanyHoliday[];
  });
}

export async function upsertCompanyHoliday(input: {
  id?: string | null;
  holidayDate: string;
  name: string;
  isActive?: boolean;
}): Promise<CompanyHoliday> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_company_holiday', {
    p_holiday_date: input.holidayDate,
    p_name: input.name.trim(),
    p_is_active: input.isActive ?? true,
    p_id: input.id ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('company_holidays');
  return data as CompanyHoliday;
}

export async function bulkUpsertCompanyHolidays(items: HolidayPresetItem[]): Promise<number> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_bulk_upsert_company_holidays', {
    p_items: items.map((item) => ({
      holiday_date: item.holiday_date,
      name: item.name,
      is_active: item.is_active ?? true,
    })),
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('company_holidays');
  return Number(data ?? 0);
}

export async function deleteCompanyHoliday(id: string): Promise<boolean> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_delete_company_holiday', {
    p_id: id,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('company_holidays');
  return Boolean(data);
}
