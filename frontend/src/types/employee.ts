
export type EmploymentStatus = "active" | "on_leave" | "inactive";

export interface Employee {
  id: string;
  employee_code: string;

  // Personal details
  first_name: string;
  middle_name: string | null;
  last_name: string | null;
  preferred_name?: string | null;
  date_of_birth?: string | null;
  gender_identity?: string | null;
  marital_status?: string | null;
  age?: number | null;

  // Contact details
  email: string | null;
  phone: string | null;
  alternate_phone?: string | null;
  personal_email?: string | null;
  work_email?: string | null;

  // Address
  current_address?: string | null;
  permanent_address?: string | null;

  // Emergency contact
  emergency_contact_name?: string | null;
  emergency_contact_relationship?: string | null;
  emergency_contact_phone?: string | null;

  // Employment details
  department: string | null;
  team?: string | null;
  job_title: string | null;
  reporting_manager?: string | null;
  date_of_joining: string;
  work_location?: string | null;
  work_timezone?: string | null;
  employment_type?: string | null;
  employment_status: EmploymentStatus;

  created_at?: string;
  updated_at?: string;
}

export interface EmployeeFormData {
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  department: string;
  job_title: string;
  date_of_joining: string;
}

export interface EmployeesResponse {
  success: boolean;
  employees: Employee[];
  message?: string;
}

export const createEmptyForm = (): EmployeeFormData => ({
  employee_code: "",
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  department: "",
  job_title: "",
  date_of_joining: new Date().toLocaleDateString("en-CA"),
});
