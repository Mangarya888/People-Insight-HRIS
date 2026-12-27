import {
  buildExpiringContractsRadar,
  type ExpiringContractRadarItem,
  type RawContractExpiryRow,
  type RawEmployeeExpiryRow,
} from '@/features/analytics/analyticsBiHelpers';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate.slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Fail-silent reader for active contracts & probation periods expiring within <= maxDays.
 * Uses only existing schema columns on public.employee_contracts (valid_to, contract_type, status)
 * and public.employees (end_date, employment_type, status). Never throws to the UI.
 */
export async function listExpiringContractsRadar(
  referenceDateIso: string,
  maxDays = 60,
  companyId?: string | null,
): Promise<ExpiringContractRadarItem[]> {
  if (!isSupabaseConfigured || !supabase || import.meta.env.MODE === 'test') return [];

  try {
    const startIso = referenceDateIso.slice(0, 10);
    const horizonIso = addDaysIso(startIso, maxDays);
    const normalizedCompanyId = typeof companyId === 'string' ? companyId.trim() : '';

    let contractQuery = supabase
      .from('employee_contracts')
      .select('id, employee_id, contract_number, contract_type, status, valid_from, valid_to')
      .eq('status', 'active')
      .not('valid_to', 'is', null)
      .gte('valid_to', startIso)
      .lte('valid_to', horizonIso);

    let employeeQuery = supabase
      .from('employees')
      .select(
        'id, employee_code, full_name, employment_type, end_date, department:departments!employees_department_id_fkey(name)',
      )
      .eq('status', 'active');

    if (normalizedCompanyId) {
      contractQuery = contractQuery.eq('company_id', normalizedCompanyId);
      employeeQuery = employeeQuery.eq('company_id', normalizedCompanyId);
    }

    const [contractsRes, employeesRes] = await Promise.all([contractQuery, employeeQuery]);

    if (employeesRes.error) return [];
    const employees = (employeesRes.data ?? []) as unknown as RawEmployeeExpiryRow[];
    const contracts = contractsRes.error
      ? []
      : ((contractsRes.data ?? []) as unknown as RawContractExpiryRow[]);

    return buildExpiringContractsRadar(contracts, employees, startIso, maxDays);
  } catch {
    return [];
  }
}
