export type UserRole = 'admin' | 'employee';
export type EmploymentType = 'permanent' | 'contract' | 'intern';
export type EmployeeStatus = 'active' | 'inactive';
export type DocumentType = 'ktp_sample' | 'cv' | 'diploma' | 'npwp_sample';
export type DocumentStatus = 'pending' | 'verified' | 'rejected';

export interface EmployeeDocument {
  id: string;
  employee_id: string;
  document_type: DocumentType;
  version: number;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  status: DocumentStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at?: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
}

export interface SalaryComponent {
  id: string;
  employee_id: string;
  effective_from: string;
  base_salary: number;
  fixed_allowance: number;
  meal_rate: number;
  created_at: string;
  updated_at: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
}

export type PayrollPeriodStatus = 'draft' | 'finalized';
export type PaymentStatus = 'unpaid' | 'paid';

export interface PayrollPeriod {
  id: string;
  company_id?: string;
  period_start: string;
  period_end: string;
  status: PayrollPeriodStatus;
  approval_instance_id?: string | null;
  calculated_by?: string | null;
  calculated_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  is_stale?: boolean;
  stale_reason?: string | null;
  stale_at?: string | null;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayrollPeriodGovernanceMeta {
  period_id: string;
  status: PayrollPeriodStatus;
  calculated_by: string | null;
  calculated_at: string | null;
  calculated_by_name: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
  is_stale: boolean;
  stale_reason: string | null;
  stale_at: string | null;
}

export interface PayrollRecord {
  id: string;
  period_id: string;
  employee_id: string;
  employee_code_snapshot: string;
  name_snapshot: string;
  department_id: string;
  department_name_snapshot: string;
  base_salary: number;
  fixed_allowance: number;
  meal_rate: number;
  present_days: number;
  meal_total: number;
  overtime_auto?: number;
  overtime_manual_adjustment?: number;
  overtime: number;
  custom_earning_total?: number;
  custom_deduction_total?: number;
  statutory_deduction_total?: number;
  tax_allowance_total?: number;
  manual_bonus?: number;
  manual_deduction?: number;
  bonus: number;
  deduction: number;
  gross: number;
  net: number;
  payment_status: PaymentStatus;
  paid_at: string | null;
}

export type PayrollComponentCategory = 'earning' | 'deduction';
export type PayrollComponentCalcMode = 'fixed' | 'per_attendance' | 'one_time';

export interface PayrollComponentDefinition {
  id: string;
  company_id: string;
  code: string;
  name: string;
  category: PayrollComponentCategory;
  calc_mode: PayrollComponentCalcMode;
  is_taxable: boolean;
  is_bpjs_basis: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmployeeCustomPayrollComponent {
  id: string;
  company_id: string;
  employee_id: string;
  component_definition_id: string;
  amount: number;
  effective_from: string | null;
  effective_to: string | null;
  target_period_start: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string;
  } | null;
  component_definition?: Pick<
    PayrollComponentDefinition,
    'id' | 'code' | 'name' | 'category' | 'calc_mode' | 'is_taxable' | 'is_bpjs_basis' | 'is_active'
  > | null;
}

export interface PayrollRecordLineItem {
  id: string;
  company_id: string;
  payroll_record_id: string;
  component_definition_id: string | null;
  code: string;
  name: string;
  category: PayrollComponentCategory;
  calc_mode: PayrollComponentCalcMode;
  is_taxable: boolean;
  is_bpjs_basis: boolean;
  quantity: number;
  unit_amount: number;
  total_amount: number;
  created_at: string;
}

export interface BulkAssignCustomComponentResult {
  assigned: number;
  updated: number;
  skipped: number;
}

export interface EmployeePayslip extends Omit<PayrollRecord, 'employee_id' | 'department_id'> {
  period_start: string;
  period_end: string;
  finalized_at: string | null;
}

export interface EmployeeSummary {
  employee_id: string;
  profile_completed: number;
  profile_total: number;
  required_docs_verified: number;
  required_docs_total: number;
}

export interface OfficeLocation {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  work_start: string;
  work_end: string;
  late_grace_minutes: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AttendanceRecord {
  id: string;
  employee_id: string;
  work_date: string;
  office_id: string;
  department_id: string;
  check_in_at: string;
  check_out_at: string | null;
  in_photo_path: string;
  out_photo_path: string | null;
  in_accuracy_m: number;
  in_distance_m: number;
  out_accuracy_m: number | null;
  out_distance_m: number | null;
  scheduled_start: string;
  scheduled_end: string;
  grace_minutes: number;
  late_minutes: number;
  schedule_id?: string | null;
  shift_id?: string | null;
  scheduled_start_at?: string | null;
  scheduled_end_at?: string | null;
  worked_minutes?: number | null;
  is_corrected?: boolean;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
  department?: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export type LeaveType = 'permission' | 'sick' | 'annual_leave' | (string & {});
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ApprovalStage = 'manager' | 'hr' | 'returned' | 'completed';
export type LeaveApprovalAction =
  | 'submitted'
  | 'resubmitted'
  | 'approved'
  | 'rejected'
  | 'returned'
  | 'cancelled'
  | 'escalated';

export interface LeaveApprovalLog {
  id: string;
  leave_request_id: string;
  actor_role_label: 'employee' | 'manager' | 'hr';
  action: LeaveApprovalAction;
  note: string | null;
  created_at: string;
}

export interface ManagerLeaveRequest {
  id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  evidence_path: string | null;
  status: LeaveStatus;
  approval_stage: ApprovalStage;
  manager_note: string | null;
  created_at: string;
  updated_at?: string;
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  leave_type_id?: string | null;
  policy_id?: string | null;
  employee_leave_policy_id?: string | null;
  deducted_working_days?: number | null;
  approval_instance_id?: string | null;
  start_date: string;
  end_date: string;
  reason: string;
  evidence_path: string | null;
  status: LeaveStatus;
  assigned_manager_id: string | null;
  approval_stage: ApprovalStage;
  manager_reviewed_by: string | null;
  manager_reviewed_at: string | null;
  manager_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at?: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
  assigned_manager?: {
    id: string;
    employee_code: string;
    full_name: string;
    status: EmployeeStatus;
    profile_id: string | null;
  } | null;
}

export type AccrualMethod = 'none' | 'upfront_annual' | 'monthly_pro_rata';
export type RoundingMode = 'half_up_2dp' | 'half_day_floor' | 'half_day_nearest';
export type LedgerEntryType =
  | 'opening_balance'
  | 'entitlement_grant'
  | 'periodic_accrual'
  | 'approved_deduction'
  | 'reversal'
  | 'hr_adjustment'
  | 'carry_forward'
  | 'carry_forward_out'
  | 'expiry';

export interface LeaveTypeConfig {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_paid: boolean;
  deducts_balance: boolean;
  requires_evidence: boolean;
  evidence_required_after_days: number | null;
  max_days_per_request: number;
  is_system: boolean;
  is_active: boolean;
}

export interface LeavePolicyEligibility {
  id: string;
  policy_id: string;
  employment_types: EmploymentType[];
  min_tenure_months: number;
  department_id: string | null;
  department?: { id: string; code: string; name: string } | null;
}

export interface LeavePolicy {
  id: string;
  policy_code: string;
  version: number;
  leave_type_id: string;
  name: string;
  effective_from: string;
  effective_to: string | null;
  annual_entitlement_days: number;
  accrual_method: AccrualMethod;
  proration_cutoff_day: number;
  require_full_month_end: boolean;
  rounding_mode: RoundingMode;
  allow_carry_forward: boolean;
  max_carry_forward_days: number;
  carry_forward_expiry_months: number | null;
  allow_negative_balance: boolean;
  is_active: boolean;
  created_at?: string;
  leave_type?: { id: string; code: string; name: string; deducts_balance: boolean } | null;
  eligibilities?: LeavePolicyEligibility[];
}

export interface EmployeeLeavePolicyAssignment {
  id: string;
  employee_id: string;
  leave_type_id: string;
  policy_id: string;
  effective_from: string;
  effective_to: string | null;
  created_at: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id: string;
    status: EmployeeStatus;
  } | null;
  leave_type?: { id: string; code: string; name: string } | null;
  policy?: {
    id: string;
    policy_code: string;
    version: number;
    name: string;
    effective_from: string;
    effective_to: string | null;
    annual_entitlement_days?: number;
    accrual_method?: AccrualMethod;
    allow_carry_forward?: boolean;
    max_carry_forward_days?: number;
    carry_forward_expiry_months?: number | null;
  } | null;
}

export interface WorkforcePolicy {
  id: string;
  code: string;
  name: string;
  default_grace_minutes: number;
  default_break_minutes: number;
  default_break_is_paid: boolean;
  allow_flexible_shifts: boolean;
  default_flex_window_minutes: number;
  max_daily_overtime_minutes: number;
  max_weekly_overtime_minutes: number;
  allow_self_correction: boolean;
  correction_window_days: number;
  is_active: boolean;
}

export interface Shift {
  id: string;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
  is_overnight: boolean;
  is_flexible: boolean;
  flex_window_minutes: number;
  break_minutes: number;
  break_is_paid: boolean;
  grace_minutes: number;
  expected_work_minutes: number;
  is_active: boolean;
}

export interface CompanyHoliday {
  id: string;
  company_id: string;
  holiday_date: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface ShiftTemplateSlot {
  id: string;
  template_id: string;
  day_offset: number;
  shift_id: string | null;
  is_day_off: boolean;
  shift?: Pick<Shift, 'id' | 'code' | 'name' | 'start_time' | 'end_time' | 'is_overnight'> | null;
}

export interface ShiftTemplate {
  id: string;
  code: string;
  name: string;
  cycle_days: 7 | 14 | 28;
  description: string | null;
  is_active: boolean;
  slots?: ShiftTemplateSlot[];
}

export interface EmployeeSchedule {
  id: string;
  employee_id: string;
  work_date: string;
  shift_id: string | null;
  template_id: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  is_day_off: boolean;
  source_type: 'manual' | 'department' | 'template_rotation';
  version: number;
  note: string | null;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id: string;
  } | null;
  shift?: Shift | null;
}

export interface ScheduleChangeLog {
  id: string;
  schedule_id: string;
  employee_id: string;
  work_date: string;
  old_shift_id: string | null;
  new_shift_id: string | null;
  old_is_day_off: boolean | null;
  new_is_day_off: boolean;
  version: number;
  reason: string | null;
  changed_by: string;
  created_at: string;
  employee?: { id: string; employee_code: string; full_name: string } | null;
  old_shift?: { id: string; code: string; name: string } | null;
  new_shift?: { id: string; code: string; name: string } | null;
}

export type OvertimeRoundingMode = 'floor' | 'nearest' | 'ceil';

export interface OvertimePolicy {
  id: string;
  code: string;
  name: string;
  rounding_minutes: 1 | 15 | 30;
  rounding_mode: OvertimeRoundingMode;
  min_overtime_minutes: number;
  salary_basis_divisor: number;
  weekday_first_hour_multiplier: number;
  weekday_subsequent_multiplier: number;
  holiday_first_hour_multiplier: number;
  holiday_subsequent_multiplier: number;
  max_daily_minutes: number;
  max_weekly_minutes: number;
  is_active: boolean;
}

export interface OvertimeRequest {
  id: string;
  employee_id: string;
  approval_instance_id?: string | null;
  work_date: string;
  requested_start_at: string;
  requested_end_at: string;
  estimated_minutes: number;
  reason: string;
  status: LeaveStatus;
  assigned_manager_id: string | null;
  approval_stage: ApprovalStage;
  manager_reviewed_by: string | null;
  manager_reviewed_at: string | null;
  manager_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  policy_id: string | null;
  attendance_id: string | null;
  is_holiday_rate: boolean;
  actual_verified_minutes: number | null;
  approved_minutes: number | null;
  hourly_rate_snapshot: number | null;
  calculated_amount: number;
  payroll_period_id: string | null;
  is_locked_in_payroll: boolean;
  created_at: string;
  updated_at?: string;
  employee?: { id: string; employee_code: string; full_name: string } | null;
}

export interface ManagerOvertimeRequest {
  id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  work_date: string;
  requested_start_at: string;
  requested_end_at: string;
  estimated_minutes: number;
  reason: string;
  status: LeaveStatus;
  approval_stage: ApprovalStage;
  manager_note: string | null;
  created_at: string;
  updated_at?: string;
}

export interface OvertimeApprovalLog {
  id: string;
  overtime_request_id: string;
  actor_role_label: 'employee' | 'manager' | 'hr';
  action: LeaveApprovalAction;
  note: string | null;
  created_at: string;
}

export type CorrectionType =
  | 'missing_checkin'
  | 'missing_checkout'
  | 'incorrect_checkin'
  | 'incorrect_checkout'
  | 'both_times';

export interface AttendanceCorrectionRequest {
  id: string;
  employee_id: string;
  attendance_id: string | null;
  approval_instance_id?: string | null;
  work_date: string;
  correction_type: CorrectionType;
  proposed_check_in_at: string | null;
  proposed_check_out_at: string | null;
  original_check_in_at: string | null;
  original_check_out_at: string | null;
  reason: string;
  evidence_path: string | null;
  status: LeaveStatus;
  assigned_manager_id: string | null;
  approval_stage: ApprovalStage;
  manager_reviewed_by: string | null;
  manager_reviewed_at: string | null;
  manager_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  applied_at: string | null;
  created_at: string;
  updated_at?: string;
  employee?: { id: string; employee_code: string; full_name: string } | null;
}

export interface ManagerAttendanceCorrection {
  id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  work_date: string;
  correction_type: CorrectionType;
  original_check_in_at: string | null;
  original_check_out_at: string | null;
  proposed_check_in_at: string | null;
  proposed_check_out_at: string | null;
  reason: string;
  evidence_path: string | null;
  status: LeaveStatus;
  approval_stage: ApprovalStage;
  manager_note: string | null;
  created_at: string;
  updated_at?: string;
}

export interface AttendanceCorrectionLog {
  id: string;
  correction_request_id: string;
  actor_role_label: 'employee' | 'manager' | 'hr';
  action: LeaveApprovalAction | 'applied';
  before_check_in_at: string | null;
  before_check_out_at: string | null;
  after_check_in_at: string | null;
  after_check_out_at: string | null;
  note: string | null;
  created_at: string;
}

export interface LeaveBalanceSummary {
  leave_type_id: string;
  leave_type_code: string;
  leave_type_name: string;
  deducts_balance: boolean;
  gross_credited?: number;
  carry_forward_credited?: number;
  total_credited: number;
  total_deducted: number;
  total_expired: number;
  available_balance: number;
  next_expiry_date: string | null;
}

export interface LeaveBalanceLedgerEntry {
  id: string;
  employee_id: string;
  leave_type_id: string;
  policy_id: string | null;
  leave_request_id: string | null;
  source_ledger_id: string | null;
  entry_type: LedgerEntryType;
  delta_days: number;
  effective_date: string;
  expires_at: string | null;
  period_key: string | null;
  note: string | null;
  created_at: string;
}

export interface SessionContext {
  user_id: string;
  role: UserRole;
  employee_id: string | null;
  employee_code: string | null;
  full_name: string | null;
  employee_status: EmployeeStatus | null;
  department_name: string | null;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Employee {
  id: string;
  company_id?: string;
  profile_id: string | null;
  employee_code: string;
  full_name: string;
  department_id: string;
  manager_id: string | null;
  department?: {
    id: string;
    code: string;
    name: string;
  } | null;
  position: string;
  hire_date: string;
  end_date: string | null;
  employment_type: EmploymentType;
  status: EmployeeStatus;
  phone: string | null;
  address: string | null;
  birth_date: string | null;
  emergency_contact: string | null;
  nik_demo: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProvisionedProfile {
  id: string;
  role: UserRole;
  created_at: string;
  linked_employee_id: string | null;
  linked_employee_code: string | null;
}

export type EmploymentClassification =
  | 'executive'
  | 'managerial'
  | 'specialist'
  | 'staff'
  | 'operational'
  | 'intern';

export type AssignmentType = 'primary' | 'secondary' | 'acting';
export type ReportingLineType = 'solid' | 'dotted';

export interface BusinessUnit {
  id: string;
  code: string;
  name: string;
  description: string | null;
  head_employee_id: string | null;
  head_name?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Branch {
  id: string;
  office_location_id: string | null;
  office_location_name?: string | null;
  code: string;
  name: string;
  city: string | null;
  address: string | null;
  timezone: string;
  is_headquarters: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface HierarchicalDepartment {
  id: string;
  code: string;
  name: string;
  parent_department_id: string | null;
  business_unit_id: string | null;
  branch_id: string | null;
  head_employee_id: string | null;
  head_name?: string | null;
  is_active: boolean;
  active_assignment_count?: number;
}

export interface JobGrade {
  id: string;
  code: string;
  name: string;
  grade_level: number;
  description: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface JobPosition {
  id: string;
  code: string;
  title: string;
  department_id: string | null;
  department_name?: string | null;
  business_unit_id: string | null;
  job_grade_id: string | null;
  job_grade_code?: string | null;
  employment_classification: EmploymentClassification;
  description: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface EmployeeAssignment {
  id: string;
  employee_id: string;
  employee_code?: string;
  full_name?: string;
  assignment_type: AssignmentType;
  business_unit_id: string | null;
  business_unit_name?: string | null;
  department_id: string;
  department_name?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  job_position_id: string | null;
  job_grade_id: string | null;
  job_grade_code?: string | null;
  position_title_snapshot: string;
  effective_from: string;
  effective_to: string | null;
  allocation_pct: number;
  note: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface ReportingLine {
  id: string;
  employee_id: string;
  employee_code?: string;
  employee_name?: string;
  manager_employee_id: string;
  manager_code?: string;
  manager_name?: string;
  line_type: ReportingLineType;
  department_id: string | null;
  effective_from: string;
  effective_to: string | null;
  note: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface OrganizationTreeResponse {
  summary: {
    total_business_units: number;
    total_branches: number;
    total_departments: number;
    total_positions: number;
    total_active_assignments: number;
  };
  business_units: BusinessUnit[];
  branches: Branch[];
  departments: HierarchicalDepartment[];
  job_grades: JobGrade[];
  job_positions: JobPosition[];
  active_assignments: EmployeeAssignment[];
  reporting_lines: ReportingLine[];
}

export interface EmployeeAssignmentHistoryResponse {
  assignments: EmployeeAssignment[];
  reporting_lines: ReportingLine[];
}

export type RbacScopeType =
  | 'global'
  | 'company'
  | 'business_unit'
  | 'department'
  | 'branch';

export interface PermissionGrant {
  permission_code: string;
  scope_type: RbacScopeType;
  scope_id: string | null;
  company_id?: string | null;
  source: 'legacy_admin_fallback' | 'role' | 'delegation';
  valid_until?: string;
}

export interface MyPermissionsResponse {
  is_legacy_admin_fallback: boolean;
  is_suspended?: boolean;
  max_rank: number;
  roles: {
    assignment_id?: string;
    role_code: string;
    role_name: string;
    hierarchy_rank: number;
    scope_type: RbacScopeType;
    scope_id: string | null;
    company_id?: string | null;
    effective_from?: string;
    effective_to?: string | null;
  }[];
  grants: PermissionGrant[];
  delegated_grants: PermissionGrant[];
}

export interface RbacRole {
  id: string;
  code: string;
  name: string;
  hierarchy_rank: number;
  is_system: boolean;
  description: string | null;
  is_active: boolean;
  permission_codes: string[];
}

export interface RbacPermissionItem {
  id: string;
  code: string;
  category: string;
  name: string;
  description: string | null;
  is_sensitive_delegation: boolean;
}

export interface RbacProfileOption {
  profile_id: string;
  base_role: UserRole;
  employee_code: string | null;
  display_name: string;
  employee_status: EmployeeStatus | null;
}

export interface UserRoleAssignmentRow {
  id: string;
  profile_id: string;
  base_role: UserRole;
  employee_code: string | null;
  display_name: string;
  role_id: string;
  role_code: string;
  role_name: string;
  hierarchy_rank: number;
  scope_type: RbacScopeType;
  scope_id: string | null;
  scope_label: string;
  effective_from: string;
  effective_to: string | null;
  note: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PermissionDelegationRow {
  id: string;
  delegator_profile_id: string;
  delegator_name: string;
  delegate_profile_id: string;
  delegate_name: string;
  delegated_permissions: string[];
  scope_type: RbacScopeType;
  scope_id: string | null;
  valid_from: string;
  valid_until: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  reason: string;
  created_at: string;
}

export interface RbacAuditLogRow {
  id: string;
  actor_profile_id: string | null;
  actor_name: string;
  action: string;
  target_type: string;
  target_id: string;
  scope_type: RbacScopeType | null;
  scope_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface RbacOverviewResponse {
  summary: {
    total_roles: number;
    total_permissions: number;
    active_assignments: number;
    active_delegations: number;
  };
  roles: RbacRole[];
  permissions: RbacPermissionItem[];
  users: RbacProfileOption[];
  assignments: UserRoleAssignmentRow[];
  delegations: PermissionDelegationRow[];
  audit_logs: RbacAuditLogRow[];
}

// ============================================================================
// G13D: Configurable Enterprise Approval Engine
// ============================================================================

export type ApprovalModuleType = 'leave' | 'overtime' | 'attendance_correction' | 'payroll';

export type ApproverType =
  | 'solid_manager'
  | 'department_head'
  | 'hr'
  | 'finance'
  | 'specific_role'
  | 'specific_employee';

export type ApprovalMode = 'all' | 'any';

export type ApprovalEscalationTarget = 'hr' | 'finance' | 'company_admin' | 'super_admin';

export type ApprovalOverallStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'returned'
  | 'cancelled';

export type ApprovalDecisionAction =
  | 'approved'
  | 'rejected'
  | 'returned'
  | 'resubmitted'
  | 'cancelled';

export interface ApprovalWorkflowStep {
  id: string;
  step_order: number;
  parallel_group_key: string;
  approval_mode: ApprovalMode;
  step_name: string;
  approver_type: ApproverType;
  target_role_code: string | null;
  target_employee_id: string | null;
  allow_delegation: boolean;
  skip_if_unassigned: boolean;
  sla_hours: number;
  escalation_target: ApprovalEscalationTarget;
}

export interface ApprovalWorkflowWithSteps {
  id: string;
  workflow_code: string;
  version: number;
  module_type: ApprovalModuleType;
  name: string;
  description: string | null;
  scope_type: RbacScopeType;
  scope_id: string | null;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  is_locked: boolean;
  created_at: string;
  steps: ApprovalWorkflowStep[];
}

export interface ApprovalInboxItem {
  instance_id: string;
  company_id?: string;
  module_type: ApprovalModuleType;
  entity_id: string;
  department_id?: string | null;
  department_name?: string | null;
  workflow_code: string;
  workflow_name: string;
  workflow_version: number;
  step_id: string;
  step_order: number;
  step_name: string;
  approver_type: ApproverType;
  approval_mode: ApprovalMode;
  requester_name: string;
  requester_code: string;
  overall_status: ApprovalOverallStatus;
  current_step_due_at: string | null;
  is_overdue: boolean;
  escalated_count: number;
  via_delegation_id: string | null;
  on_behalf_of_profile_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ApprovalMonitoringRow {
  instance_id: string;
  company_id?: string;
  module_type: ApprovalModuleType;
  entity_id: string;
  department_id?: string | null;
  department_name?: string | null;
  workflow_code: string;
  workflow_name: string;
  workflow_version: number;
  overall_status: ApprovalOverallStatus;
  current_step_order: number;
  current_step_started_at: string;
  current_step_due_at: string | null;
  is_overdue: boolean;
  escalated_count: number;
  last_escalated_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at?: string;
  requester_name: string;
  requester_code: string;
}

export interface ApprovalStepDecisionRow {
  id: string;
  instance_id?: string;
  company_id?: string;
  step_order: number;
  step_name: string;
  approver_type: string;
  actor_profile_id: string;
  actor_name?: string;
  acted_via_delegation_id: string | null;
  on_behalf_of_profile_id?: string | null;
  on_behalf_of_name?: string | null;
  action: ApprovalDecisionAction | 'submitted' | 'escalated';
  previous_status?: string | null;
  new_status?: string | null;
  note: string | null;
  created_at: string;
}

export interface MyApprovalHistoryRow {
  decision_id: string;
  instance_id: string;
  company_id: string;
  module_type: ApprovalModuleType;
  entity_id: string;
  workflow_name: string;
  workflow_version: number;
  step_order: number;
  step_name: string;
  approver_type: string;
  action: 'approved' | 'rejected' | 'returned' | 'escalated';
  previous_status: string | null;
  new_status: string | null;
  acted_via_delegation_id: string | null;
  on_behalf_of_profile_id: string | null;
  note: string | null;
  created_at: string;
  current_overall_status: ApprovalOverallStatus;
  requester_name: string;
  requester_code: string;
}

export interface NotificationItem {
  id: string;
  company_id: string;
  event_type:
    | 'request_created'
    | 'approval_submitted'
    | 'approval_approved'
    | 'approval_rejected'
    | 'approval_returned'
    | 'approval_resubmitted'
    | 'approval_cancelled'
    | 'delegation_created'
    | 'delegation_updated'
    | 'delegation_revoked'
    | 'sla_overdue'
    | 'approval_escalated';
  module_type: string | null;
  entity_id: string | null;
  approval_instance_id: string | null;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsResponse {
  unread_count: number;
  items: NotificationItem[];
}

// ============================================================================
// G14: Enterprise Multi-Company & Group Management
// ============================================================================

export type CompanyMembershipRole = 'member' | 'company_admin' | 'group_admin';

export interface CompanyGroup {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

export interface CompanySummary {
  id: string;
  group_id: string;
  group_name: string;
  code: string;
  legal_name: string;
  display_name: string;
  registration_number_demo: string | null;
  tax_id_demo: string | null;
  address: string | null;
  city: string | null;
  logo_url: string | null;
  timezone: string;
  currency: string;
  is_active: boolean;
  is_default: boolean;
  is_current: boolean;
  membership_role: CompanyMembershipRole;
  employee_code_prefix: string | null;
  default_work_start: string | null;
  default_work_end: string | null;
  default_late_grace_minutes: number | null;
  allow_cross_dept_assignments: boolean | null;
  require_finance_overtime_approval: boolean | null;
  enable_enterprise_approval_engine: boolean | null;
}

export interface MyCompaniesResponse {
  active_company_id: string | null;
  companies: CompanySummary[];
}

export interface GroupDashboardCompanyRow {
  company_id: string;
  company_code: string;
  display_name: string;
  currency: string;
  timezone: string;
  total_employees?: number;
  active_employees: number;
  present_days_30d: number;
  late_days_30d: number;
  absent_days_30d?: number;
  approved_leave_days_30d: number;
  approved_overtime_hours_30d: number;
  pending_approvals: number;
  finalized_payroll_net: number | null;
  finalized_payroll_gross?: number | null;
}

export interface GroupPayrollByCurrency {
  currency: string;
  company_count: number;
  total_finalized_net: number;
  total_finalized_gross?: number;
}

export interface GroupDashboardFilterOption {
  id: string;
  company_id: string;
  company_code: string;
  name: string;
}

export interface GroupDashboardResponse {
  total_companies: number;
  total_employees?: number;
  total_active_employees: number;
  pending_approvals: number;
  date_range?: { start_date: string; end_date: string };
  payroll_by_currency: GroupPayrollByCurrency[];
  attendance_summary?: {
    expected_days: number;
    present_days: number;
    late_days: number;
    absent_days: number;
    presence_rate_pct: number;
  };
  leave_summary?: {
    approved_requests: number;
    approved_working_days: number;
  };
  companies: GroupDashboardCompanyRow[];
  department_comparison?: {
    company_code: string;
    department_id: string;
    department_name: string;
    active_employees: number;
    present_days: number;
    late_days: number;
  }[];
  monthly_trends?: {
    month: string;
    present_days: number;
    absent_days: number;
    late_days: number;
  }[];
  filter_options?: {
    departments: GroupDashboardFilterOption[];
    branches: GroupDashboardFilterOption[];
    business_units: GroupDashboardFilterOption[];
  };
}

// ============================================================================
// G15-B.5: Payroll Expansion & Compensation (0032 & 0033)
// ============================================================================

export type StatutoryCountryCode = 'ID' | 'SG';
export type PtkpStatus = 'TK/0' | 'TK/1' | 'TK/2' | 'TK/3' | 'K/0' | 'K/1' | 'K/2' | 'K/3';
export type TaxMethod = 'gross' | 'gross_up';
export type SgResidencyStatus = 'citizen' | 'pr' | 'foreigner';
export type TerCategory = 'A' | 'B' | 'C';
export type OffcycleRunType = 'thr' | 'bonus' | 'final_settlement';
export type OffcycleRunStatus = 'draft' | 'finalized';
export type RevisionType = 'supplement' | 'reversal' | 'correction';
export type RevisionRunStatus = 'draft' | 'finalized' | 'rejected';
export type BankBatchSourceType = 'regular' | 'offcycle' | 'revision';

export interface EmployeeTaxProfile {
  id: string;
  company_id: string;
  employee_id: string;
  country_code: StatutoryCountryCode;
  ptkp_status: PtkpStatus;
  tax_method: TaxMethod;
  has_npwp: boolean;
  bpjs_kesehatan_active: boolean;
  bpjs_tk_active: boolean;
  jkk_risk_rate: number;
  sg_residency_status: SgResidencyStatus;
  effective_from: string;
  created_at?: string;
  updated_at?: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
}

export interface PayrollStatutoryBreakdown {
  id: string;
  company_id: string;
  period_id: string;
  payroll_record_id: string;
  employee_id: string;
  prorata_factor: number;
  active_contract_days: number;
  total_period_days: number;
  prorated_base_salary: number;
  prorated_fixed_allowance: number;
  attendance_locked_period_id: string | null;
  post_lock_adjustments_applied: number;
  country_code: StatutoryCountryCode;
  ter_category: TerCategory | null;
  tax_rate_pct: number;
  pph21_amount: number;
  bpjs_kes_employee: number;
  bpjs_kes_employer: number;
  bpjs_tk_jht_employee: number;
  bpjs_tk_jht_employer: number;
  bpjs_tk_jp_employee: number;
  bpjs_tk_jp_employer: number;
  bpjs_tk_jkk_employer: number;
  bpjs_tk_jkm_employer: number;
  sg_cpf_employee: number;
  sg_cpf_employer: number;
  total_employee_statutory: number;
  total_employer_statutory: number;
  calculation_snapshot?: Record<string, unknown>;
}

export interface ComputeStatutoryPeriodResult {
  period_id: string;
  company_id: string;
  records_computed: number;
  attendance_locked_period_id: string | null;
  total_post_lock_adjustments_applied: number;
  total_employee_statutory: number;
  total_employer_statutory: number;
}

export interface PayrollOffcycleRun {
  id: string;
  company_id: string;
  run_type: OffcycleRunType;
  effective_date: string;
  status: OffcycleRunStatus;
  idempotency_key: string;
  note: string | null;
  total_gross: number;
  total_tax: number;
  total_net: number;
  created_by: string;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayrollOffcycleItem {
  id: string;
  company_id: string;
  run_id: string;
  employee_id: string;
  offboarding_id: string | null;
  employee_code_snapshot: string;
  name_snapshot: string;
  service_months: number;
  prorata_ratio: number;
  base_salary_basis: number;
  severance_amount: number;
  service_pay_amount: number;
  unused_leave_payout: number;
  gross_amount: number;
  tax_amount: number;
  net_amount: number;
  calculation_snapshot?: Record<string, unknown>;
  created_at: string;
}

export interface OffcycleGenerateResult {
  replayed: boolean;
  run_id: string;
  run_type: OffcycleRunType;
  status: OffcycleRunStatus;
  items_count?: number;
  total_gross: number;
  total_tax: number;
  total_net: number;
}

export interface PayrollRevisionRun {
  id: string;
  company_id: string;
  source_period_id: string;
  revision_no: number;
  revision_type: RevisionType;
  reason: string;
  status: RevisionRunStatus;
  requested_by: string;
  approved_by: string | null;
  approved_at: string | null;
  idempotency_key: string;
  total_delta_gross: number;
  total_delta_deduction: number;
  total_delta_net: number;
  created_at: string;
  updated_at: string;
}

export interface PayrollRevisionItem {
  id: string;
  company_id: string;
  revision_run_id: string;
  source_record_id: string;
  employee_id: string;
  employee_code_snapshot: string;
  name_snapshot: string;
  delta_gross: number;
  delta_deduction: number;
  delta_net: number;
  note: string | null;
  created_at: string;
}

export interface RevisionGenerateResult {
  replayed: boolean;
  revision_run_id: string;
  source_period_id?: string;
  revision_no: number;
  status: RevisionRunStatus;
  items_count?: number;
  total_delta_gross?: number;
  total_delta_deduction?: number;
  total_delta_net: number;
}

export interface PayrollBankBatch {
  id: string;
  company_id: string;
  source_type: BankBatchSourceType;
  source_id: string;
  currency: string;
  row_count: number;
  total_transfer_amount: number;
  csv_payload: string;
  payload_sha256: string;
  simulation_only: boolean;
  idempotency_key: string;
  generated_by: string;
  created_at: string;
}

export interface BankBatchGenerateResult {
  replayed: boolean;
  batch_id: string;
  source_type?: BankBatchSourceType;
  source_id?: string;
  currency?: string;
  row_count: number;
  total_transfer_amount: number;
  payload_sha256: string;
  simulation_only: boolean;
  csv_payload: string;
}

export interface EmployeeOffboardingSummary {
  id: string;
  company_id: string;
  employee_id: string;
  effective_date: string;
  reason: string;
  status: string;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    department_id?: string | null;
  } | null;
}

// ============================================================================
// G15-B.6: Enterprise Integration & System Reliability (0034)
// ============================================================================

export type OutboxEventStatus =
  | 'pending'
  | 'processing'
  | 'delivered'
  | 'retrying'
  | 'dead_letter';

export type DeliveryOutcome = 'success' | 'failed';
export type ApiKeyStatus = 'active' | 'revoked' | 'expired';
export type ReliabilityStatus = 'healthy' | 'degraded' | 'critical';

export interface IntegrationWebhookEndpoint {
  id: string;
  company_id: string;
  name: string;
  target_url: string;
  secret_sha256: string;
  subscribed_events: string[];
  is_active: boolean;
  max_retries: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface IntegrationOutboxEvent {
  id: string;
  company_id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  idempotency_key: string;
  payload: Record<string, unknown>;
  status: OutboxEventStatus;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  signature_sha256: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface EmitIntegrationEventResult {
  replayed: boolean;
  event_id: string;
  event_type: string;
  status: OutboxEventStatus;
  signature_sha256: string;
}

export interface IntegrationDeliveryAttempt {
  id: string;
  company_id: string;
  event_id: string;
  endpoint_id: string | null;
  attempt_no: number;
  http_status: number | null;
  latency_ms: number;
  outcome: DeliveryOutcome;
  error_message: string | null;
  created_at: string;
}

export interface IntegrationApiKey {
  id: string;
  company_id: string;
  key_name: string;
  key_prefix: string;
  key_hash_sha256: string;
  scopes: string[];
  rate_limit_per_min: number;
  status: ApiKeyStatus;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface IssuedSyntheticApiKey {
  id: string;
  company_id: string;
  key_name: string;
  key_prefix: string;
  key_hash_sha256: string;
  synthetic_key: string;
  scopes: string[];
  rate_limit_per_min: number;
  status: ApiKeyStatus;
  expires_at: string;
  simulation_only: boolean;
}

export interface ApiKeyVerifyResult {
  valid: boolean;
  reason?: string;
  key_id?: string;
  company_id?: string;
  key_name?: string;
  scopes?: string[];
  rate_limit_per_min?: number;
}

export interface SystemReliabilityAudit {
  id: string;
  company_id: string;
  executed_by: string;
  rls_coverage_pct: number;
  secdef_safe_pct: number;
  private_buckets_count: number;
  unvalidated_constraints_count: number;
  pending_outbox_count: number;
  dead_letter_count: number;
  overall_status: ReliabilityStatus;
  details: {
    public_tables_total?: number;
    rls_enabled_tables?: number;
    secdef_total?: number;
    secdef_safe?: number;
    public_buckets_count?: number;
    active_api_keys?: number;
    active_webhook_endpoints?: number;
  };
  created_at: string;
}
