
import type {
  Employee,
  EmploymentStatus,
} from "../types/employee";

interface EmployeeTableProps {
  employees: Employee[];
  onEdit: (employee: Employee) => void;
  onDelete: (id: string) => void;
  onStatusChange: (
    id: string,
    status: EmploymentStatus
  ) => void;
}

function EmployeeTable({
  employees,
  onEdit,
  onDelete,
  onStatusChange,
}: EmployeeTableProps) {
  if (employees.length === 0) {
    return (
      <p className="empty-message">
        No employees found. Add your first employee.
      </p>
    );
  }

  function formatStatus(status: EmploymentStatus) {
    switch (status) {
      case "active":
        return "Active";
      case "on_leave":
        return "On Leave";
      case "inactive":
        return "Inactive";
      default:
        return status;
    }
  }

  return (
    <div className="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>Employee Code</th>
            <th>Name</th>
            <th>Department</th>
            <th>Job Title</th>
            <th>Status</th>
            <th>Change Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {employees.map((employee) => (
            <tr key={employee.id}>
              <td>{employee.employee_code}</td>

              <td>
                {employee.first_name}{" "}
                {employee.last_name ?? ""}
              </td>

              <td>{employee.department || "—"}</td>

              <td>{employee.job_title || "—"}</td>

              <td>
                <span
                  className={`employee-status ${employee.employment_status}`}
                >
                  {formatStatus(employee.employment_status)}
                </span>
              </td>

              <td>
                <select
                  className="status-select"
                  value={employee.employment_status}
                  onChange={(event) =>
                    onStatusChange(
                      employee.id,
                      event.target.value as EmploymentStatus
                    )
                  }
                  aria-label={`Change status for ${employee.first_name}`}
                >
                  <option value="active">Active</option>
                  <option value="on_leave">On Leave</option>
                  <option value="inactive">Inactive</option>
                </select>
              </td>

              <td>
                <div className="employee-actions">
                  <button
                    type="button"
                    onClick={() => onEdit(employee)}
                  >
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete ${employee.first_name} ${employee.last_name ?? ""}?`
                        )
                      ) {
                        onDelete(employee.id);
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default EmployeeTable;
