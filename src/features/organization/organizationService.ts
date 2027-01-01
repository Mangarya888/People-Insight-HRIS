import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  buildQueryCacheKey,
  fetchWithSwrCache,
  invalidateQueryCache,
} from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';
import type {
  AssignmentType,
  Branch,
  BusinessUnit,
  EmployeeAssignment,
  EmployeeAssignmentHistoryResponse,
  EmploymentClassification,
  HierarchicalDepartment,
  JobGrade,
  JobPosition,
  OfficeLocation,
  OrganizationTreeResponse,
  ReportingLine,
  ReportingLineType,
} from '@/types/domain';


export async function adminGetOrganizationTree(
  includeInactive = false,
): Promise<OrganizationTreeResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_get_organization_tree', {
    p_include_inactive: includeInactive,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as OrganizationTreeResponse;
}

export async function adminGetEmployeeAssignmentHistory(
  employeeId: string,
): Promise<EmployeeAssignmentHistoryResponse> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_get_employee_assignment_history', {
    p_employee_id: employeeId,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeAssignmentHistoryResponse;
}

export async function listOfficeLocationsForBranches(): Promise<OfficeLocation[]> {
  const cacheKey = buildQueryCacheKey(null, 'office_locations:branches');
  return fetchWithSwrCache(cacheKey, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('office_locations')
      .select('*')
      .order('is_active', { ascending: false });
    if (error) throw new Error(mapFriendlyError(error));
    return (data ?? []) as OfficeLocation[];
  });
}

export async function adminUpsertBusinessUnit(input: {
  id?: string | null;
  code: string;
  name: string;
  description?: string | null;
  head_employee_id?: string | null;
  is_active: boolean;
}): Promise<BusinessUnit> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_business_unit', {
    p_id: input.id || null,
    p_code: input.code,
    p_name: input.name,
    p_description: input.description || null,
    p_head_employee_id: input.head_employee_id || null,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as BusinessUnit;
}

export async function adminUpsertBranch(input: {
  id?: string | null;
  code: string;
  name: string;
  office_location_id?: string | null;
  city?: string | null;
  address?: string | null;
  timezone?: string;
  is_headquarters: boolean;
  is_active: boolean;
}): Promise<Branch> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_branch', {
    p_id: input.id || null,
    p_code: input.code,
    p_name: input.name,
    p_office_location_id: input.office_location_id || null,
    p_city: input.city || null,
    p_address: input.address || null,
    p_timezone: input.timezone || 'Asia/Makassar',
    p_is_headquarters: input.is_headquarters,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as Branch;
}

export async function adminUpsertDepartmentHierarchy(input: {
  id?: string | null;
  code: string;
  name: string;
  parent_department_id?: string | null;
  business_unit_id?: string | null;
  branch_id?: string | null;
  head_employee_id?: string | null;
  is_active: boolean;
}): Promise<HierarchicalDepartment> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_department_hierarchy', {
    p_id: input.id || null,
    p_code: input.code,
    p_name: input.name,
    p_parent_department_id: input.parent_department_id || null,
    p_business_unit_id: input.business_unit_id || null,
    p_branch_id: input.branch_id || null,
    p_head_employee_id: input.head_employee_id || null,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  invalidateQueryCache('departments');
  return data as HierarchicalDepartment;
}

export async function adminUpsertJobGrade(input: {
  id?: string | null;
  code: string;
  name: string;
  grade_level: number;
  description?: string | null;
  is_active: boolean;
}): Promise<JobGrade> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_job_grade', {
    p_id: input.id || null,
    p_code: input.code,
    p_name: input.name,
    p_grade_level: input.grade_level,
    p_description: input.description || null,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as JobGrade;
}

export async function adminUpsertJobPosition(input: {
  id?: string | null;
  code: string;
  title: string;
  department_id?: string | null;
  business_unit_id?: string | null;
  job_grade_id?: string | null;
  employment_classification: EmploymentClassification;
  description?: string | null;
  is_active: boolean;
}): Promise<JobPosition> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_job_position', {
    p_id: input.id || null,
    p_code: input.code,
    p_title: input.title,
    p_department_id: input.department_id || null,
    p_business_unit_id: input.business_unit_id || null,
    p_job_grade_id: input.job_grade_id || null,
    p_employment_classification: input.employment_classification,
    p_description: input.description || null,
    p_is_active: input.is_active,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as JobPosition;
}

export async function adminAssignEmployee(input: {
  employee_id: string;
  assignment_type: AssignmentType;
  department_id: string;
  job_position_id?: string | null;
  job_grade_id?: string | null;
  branch_id?: string | null;
  business_unit_id?: string | null;
  effective_from: string;
  effective_to?: string | null;
  allocation_pct: number;
  note?: string | null;
  auto_close_previous: boolean;
}): Promise<EmployeeAssignment> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_assign_employee', {
    p_employee_id: input.employee_id,
    p_assignment_type: input.assignment_type,
    p_department_id: input.department_id,
    p_job_position_id: input.job_position_id || null,
    p_job_grade_id: input.job_grade_id || null,
    p_branch_id: input.branch_id || null,
    p_business_unit_id: input.business_unit_id || null,
    p_effective_from: input.effective_from,
    p_effective_to: input.effective_to || null,
    p_allocation_pct: input.allocation_pct,
    p_note: input.note || null,
    p_auto_close_previous: input.auto_close_previous,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeAssignment;
}

export async function adminEndEmployeeAssignment(input: {
  assignment_id: string;
  effective_to: string;
  note?: string | null;
}): Promise<EmployeeAssignment> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_end_employee_assignment', {
    p_assignment_id: input.assignment_id,
    p_effective_to: input.effective_to,
    p_note: input.note || null,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as EmployeeAssignment;
}

export async function adminUpsertReportingLine(input: {
  id?: string | null;
  employee_id: string;
  manager_employee_id: string;
  line_type: ReportingLineType;
  department_id?: string | null;
  effective_from: string;
  effective_to?: string | null;
  note?: string | null;
  is_active: boolean;
  auto_close_previous: boolean;
}): Promise<ReportingLine> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('admin_upsert_reporting_line', {
    p_id: input.id || null,
    p_employee_id: input.employee_id,
    p_manager_employee_id: input.manager_employee_id,
    p_line_type: input.line_type,
    p_department_id: input.department_id || null,
    p_effective_from: input.effective_from,
    p_effective_to: input.effective_to || null,
    p_note: input.note || null,
    p_is_active: input.is_active,
    p_auto_close_previous: input.auto_close_previous,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return data as ReportingLine;
}
