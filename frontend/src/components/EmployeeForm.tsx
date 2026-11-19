
import type {
  ChangeEvent,
  FormEvent,
} from "react";
import type { EmployeeFormData } from "../types/employee";


interface EmployeeFormProps {
  form: EmployeeFormData;
  saving: boolean;
  isEditing: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}

function EmployeeForm({
  form,
  saving,
  isEditing,
  onChange,
  onSubmit,
  onCancel,
}: EmployeeFormProps) {
  return (
    <form className="employee-form" onSubmit={onSubmit}>
      <h3>{isEditing ? "Edit Employee" : "Register New Employee"}</h3>

      <div className="form-grid">
        <label>
          Employee Code *
          <input
            name="employee_code"
            value={form.employee_code}
            onChange={onChange}
            placeholder="EMP002"
            required
          />
        </label>

        <label>
          First Name *
          <input
            name="first_name"
            value={form.first_name}
            onChange={onChange}
            placeholder="First name"
            required
          />
        </label>

        <label>
          Last Name
          <input
            name="last_name"
            value={form.last_name}
            onChange={onChange}
            placeholder="Last name"
          />
        </label>

        <label>
          Email
          <input
            type="email"
            name="email"
            value={form.email}
            onChange={onChange}
            placeholder="employee@example.com"
          />
        </label>

        <label>
          Phone
          <input
            type="tel"
            name="phone"
            value={form.phone}
            onChange={onChange}
            placeholder="Phone number"
          />
        </label>

        <label>
          Department
          <input
            name="department"
            value={form.department}
            onChange={onChange}
            placeholder="IT, HR, Finance"
          />
        </label>

        <label>
          Job Title
          <input
            name="job_title"
            value={form.job_title}
            onChange={onChange}
            placeholder="Software Developer"
          />
        </label>

        <label>
          Date of Joining *
          <input
            type="date"
            name="date_of_joining"
            value={form.date_of_joining}
            onChange={onChange}
            required
          />
        </label>
      </div>

      <div className="form-actions">
        <button
          className="add-employee-button"
          type="submit"
          disabled={saving}
        >
          {saving
            ? "Saving..."
            : isEditing
              ? "Update Employee"
              : "Save Employee"}
        </button>

        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export default EmployeeForm;
