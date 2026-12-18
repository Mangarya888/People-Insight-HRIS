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
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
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
  } | null;
}

export type PayrollPeriodStatus = 'draft' | 'finalized';
export type PaymentStatus = 'unpaid' | 'paid';

export interface PayrollPeriod {
  id: string;
  period_start: string;
  period_end: string;
  status: PayrollPeriodStatus;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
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
  overtime: number;
  bonus: number;
  deduction: number;
  gross: number;
  net: number;
  payment_status: PaymentStatus;
  paid_at: string | null;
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
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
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
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  leave_type_id?: string | null;
  policy_id?: string | null;
  employee_leave_policy_id?: string | null;
  deducted_working_days?: number | null;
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
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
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
  } | null;
}

export interface LeaveBalanceSummary {
  leave_type_id: string;
  leave_type_code: string;
  leave_type_name: string;
  deducts_balance: boolean;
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
