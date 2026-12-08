export type UserRole = 'admin' | 'employee';
export type EmploymentType = 'permanent' | 'contract' | 'intern';
export type EmployeeStatus = 'active' | 'inactive';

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
