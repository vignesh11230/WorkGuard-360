import { useReadIndex, fields } from "../utils/readUnread";
import { useMemo, useState } from "react";
import type { Employee, EmploymentStatus } from "../types/employee";
import "./EmployeeTable.css";
import SearchableSelect from "./SearchableSelect";

interface EmployeeTableProps {
  employees: Employee[];
  onEdit: (employee: Employee) => void;
  onDelete: (id: string) => void | Promise<void>;
  onStatusChange: (id: string, status: EmploymentStatus) => void | Promise<void>;
}

const STATUS_LABELS: Record<EmploymentStatus, string> = {
  active: "Active",
  on_leave: "On leave",
  inactive: "Inactive",
};

function EmployeeTable({ employees, onEdit, onDelete, onStatusChange }: EmployeeTableProps) {
  const reads=useReadIndex("employee",employees,e=>e.id,e=>fields(e,["id","employee_code","first_name","last_name","department","designation","employment_status","email","updated_at"]));
  const [pendingDelete, setPendingDelete] = useState<Employee | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "department" | "code">("name");

  const sortedEmployees = useMemo(() => [...employees].sort((a, b) => {
    if (sortBy === "department") return (a.department ?? "").localeCompare(b.department ?? "");
    if (sortBy === "code") return a.employee_code.localeCompare(b.employee_code);
    return `${a.first_name} ${a.last_name ?? ""}`.localeCompare(`${b.first_name} ${b.last_name ?? ""}`);
  }), [employees, sortBy]);

  function closeDelete() {
    if (deleting) return;
    setPendingDelete(null);
    setConfirmation("");
    setDeleteError("");
  }

  async function confirmDelete() {
    if (!pendingDelete || confirmation !== "DELETE" || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDelete(pendingDelete.id);
      setPendingDelete(null);
      setConfirmation("");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete employee.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="wg-directory" aria-label="Employee directory">
      <div className="wg-directory-heading">
        <div><h2>Team members</h2><p>Browse and manage employee information</p></div>
        <label className="wg-directory-sort">Sort by
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
            <option value="name">Name</option><option value="department">Department</option><option value="code">Employee code</option>
          </select>
        </label>
      </div>
      <div className="wg-directory-scroll">
        <table className="wg-directory-table">
          <thead><tr><th>Employee</th><th>Employee ID</th><th>Department</th><th>Designation</th><th>Status</th><th>Update status</th><th className="wg-directory-actions-col">Actions</th></tr></thead>
          <tbody>
            {sortedEmployees.map((employee) => {
              const name = `${employee.first_name} ${employee.last_name ?? ""}`.trim();
              const initials = `${employee.first_name?.charAt(0) ?? ""}${employee.last_name?.charAt(0) ?? ""}`.toUpperCase();
              return <tr key={employee.id} {...reads.passive(employee)}>
                <td><div className="wg-directory-person"><span className="wg-directory-avatar" aria-hidden="true">{initials || "?"}</span><div className="wg-directory-identity"><strong>{name}</strong><span title={employee.email ?? ""}>{employee.email || "No email provided"}</span></div></div></td>
                <td><span className="wg-directory-code">{employee.employee_code}</span></td>
                <td>{employee.department || "—"}</td>
                <td>{employee.job_title || "—"}</td>
                <td><span className={`wg-directory-status wg-directory-status--${employee.employment_status}`}><span className="wg-directory-dot" />{STATUS_LABELS[employee.employment_status]}</span></td>
                <td><select className="wg-directory-status-select" value={employee.employment_status} onChange={(event) => void onStatusChange(employee.id, event.target.value as EmploymentStatus)} aria-label={`Change status for ${name}`}><option value="active">Active</option><option value="on_leave">On leave</option><option value="inactive">Inactive</option></select></td>
                <td><div className="wg-directory-actions"><button type="button" className="wg-directory-edit" onClick={() => {reads.markRead(employee);onEdit(employee);}} aria-label={`Edit ${name}`}>Edit</button><button type="button" className="wg-directory-delete" onClick={() => { setPendingDelete(employee); setConfirmation(""); setDeleteError(""); }} aria-label={`Permanently delete ${name}`}>Delete</button></div></td>
              </tr>;
            })}
          </tbody>
        </table>
        {sortedEmployees.length === 0 && <div className="wg-directory-empty">No employees match your current filters.</div>}
      </div>
      <div className="wg-directory-footer">Showing <strong>{employees.length}</strong> team member{employees.length === 1 ? "" : "s"}</div>

      {pendingDelete && <div className="wg-directory-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDelete(); }}>
        <div className="wg-directory-modal" role="dialog" aria-modal="true" aria-labelledby="wg-delete-title" aria-describedby="wg-delete-description">
          <div className="wg-directory-warning-icon" aria-hidden="true">!</div>
          <h2 id="wg-delete-title">Permanently delete employee?</h2>
          <p id="wg-delete-description">This will permanently delete <strong>{pendingDelete.first_name} {pendingDelete.last_name ?? ""}</strong> and their linked records. This action cannot be undone.</p>
          <label htmlFor="wg-delete-confirmation">Type <strong>DELETE</strong> to confirm</label>
          <input id="wg-delete-confirmation" autoFocus autoComplete="off" spellCheck={false} value={confirmation} disabled={deleting} onChange={(event) => setConfirmation(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void confirmDelete(); if (event.key === "Escape") closeDelete(); }} placeholder="DELETE" />
          {deleteError && <p className="wg-directory-delete-error" role="alert">{deleteError}</p>}
          <div className="wg-directory-modal-actions"><button type="button" onClick={closeDelete} disabled={deleting}>Cancel</button><button type="button" className="wg-directory-confirm-delete" onClick={() => void confirmDelete()} disabled={confirmation !== "DELETE" || deleting}>{deleting ? "Deleting…" : "Delete permanently"}</button></div>
        </div>
      </div>}
    </section>
  );
}

export default EmployeeTable;
