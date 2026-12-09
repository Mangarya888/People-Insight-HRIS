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

export type LeaveType = 'permission' | 'sick' | 'annual_leave';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  evidence_path: string | null;
  status: LeaveStatus;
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
