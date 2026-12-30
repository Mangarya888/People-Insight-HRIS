import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  CompanyGroup,
  CompanyMembershipRole,
  GroupDashboardResponse,
  MyCompaniesResponse,
} from '@/types/domain';
import type {
  CompanyConfigFormValues,
  CompanyFormValues,
  CompanyGroupFormValues,
} from '@/features/companies/companySchemas';


export async function getMyCompanies(): Promise<MyCompaniesResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_companies');
  if (error) throw new Error(mapFriendlyError(error));
  return data as MyCompaniesResponse;
}

export async function switchActiveCompany(companyId: string): Promise<{
  active_company_id: string;
  company_code: string;
  display_name: string;
  timezone: string;
  currency: string;
}> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('switch_active_company', {
    p_company_id: companyId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as {
    active_company_id: string;
    company_code: string;
    display_name: string;
    timezone: string;
    currency: string;
  };
}

export async function listCompanyGroups(): Promise<CompanyGroup[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('company_groups')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as CompanyGroup[];
}

export async function upsertCompanyGroup(
  id: string | null,
  values: CompanyGroupFormValues,
): Promise<CompanyGroup> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_company_group', {
    p_id: id,
    p_code: values.code,
    p_name: values.name,
    p_description: values.description?.trim() || null,
    p_is_active: values.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as CompanyGroup;
}

export async function upsertCompany(
  id: string | null,
  values: CompanyFormValues,
): Promise<unknown> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_company', {
    p_id: id,
    p_group_id: values.group_id,
    p_code: values.code,
    p_legal_name: values.legal_name,
    p_display_name: values.display_name,
    p_registration_number_demo: values.registration_number_demo?.trim() || null,
    p_tax_id_demo: values.tax_id_demo?.trim() || null,
    p_address: values.address?.trim() || null,
    p_city: values.city?.trim() || null,
    p_logo_url: values.logo_url?.trim() || null,
    p_timezone: values.timezone,
    p_currency: values.currency.toUpperCase(),
    p_is_active: values.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data;
}

export async function updateCompanyConfig(
  companyId: string,
  values: CompanyConfigFormValues,
): Promise<unknown> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_update_company_config', {
    p_company_id: companyId,
    p_employee_code_prefix: values.employee_code_prefix,
    p_default_work_start: values.default_work_start,
    p_default_work_end: values.default_work_end,
    p_default_late_grace_minutes: values.default_late_grace_minutes,
    p_allow_cross_dept_assignments: values.allow_cross_dept_assignments,
    p_require_finance_overtime_approval: values.require_finance_overtime_approval,
    p_enable_enterprise_approval_engine: values.enable_enterprise_approval_engine,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data;
}

export async function manageCompanyMembership(input: {
  profileId: string;
  companyId: string;
  membershipRole: CompanyMembershipRole;
  isActive: boolean;
  revokeReason?: string;
}): Promise<unknown> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_manage_company_membership', {
    p_profile_id: input.profileId,
    p_company_id: input.companyId,
    p_membership_role: input.membershipRole,
    p_is_active: input.isActive,
    p_revoke_reason: input.revokeReason?.trim() || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data;
}

export async function getGroupDashboard(filters?: {
  groupId?: string | null;
  companyId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  departmentId?: string | null;
  branchId?: string | null;
  businessUnitId?: string | null;
}): Promise<GroupDashboardResponse> {
  const client = requireSupabaseClient();
  const hasExtendedFilters = Boolean(
    filters?.startDate ||
      filters?.endDate ||
      filters?.departmentId ||
      filters?.branchId ||
      filters?.businessUnitId,
  );
  if (hasExtendedFilters) {
    const { data, error } = await client.rpc('get_group_dashboard_v2', {
      p_group_id: filters?.groupId ?? null,
      p_company_id: filters?.companyId ?? null,
      p_start_date: filters?.startDate ?? null,
      p_end_date: filters?.endDate ?? null,
      p_department_id: filters?.departmentId ?? null,
      p_branch_id: filters?.branchId ?? null,
      p_business_unit_id: filters?.businessUnitId ?? null,
    });
    if (error) throw new Error(mapFriendlyError(error));
    return data as GroupDashboardResponse;
  }
  const { data, error } = await client.rpc('get_group_dashboard', {
    p_group_id: filters?.groupId ?? null,
    p_company_id: filters?.companyId ?? null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as GroupDashboardResponse;
}

export interface GroupExpiringContractRadarItem {
  company_id: string;
  company_code: string;
  company_name: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  department_name: string;
  contract_type: 'permanent' | 'contract' | 'intern' | string;
  contract_number: string | null;
  end_date: string;
  days_remaining: number;
}

export async function getGroupExpiringContractsRadar(filters?: {
  groupId?: string | null;
  companyId?: string | null;
  maxDays?: number;
}): Promise<GroupExpiringContractRadarItem[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_group_expiring_contracts_radar', {
    p_group_id: filters?.groupId ?? null,
    p_company_id: filters?.companyId ?? null,
    p_max_days: filters?.maxDays ?? 60,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return Array.isArray(data) ? (data as GroupExpiringContractRadarItem[]) : [];
}
