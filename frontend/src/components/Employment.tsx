import { useEffect, useMemo, useState } from "react";
import type { Employee } from "../types/employee";
import type { LoggedInUser } from "./Login";
import { authHeaders } from "../utils/auth";

interface Props {
  user: LoggedInUser;
  employees: Employee[];
}

type Field =
  | "employee_code"
  | "department"
  | "team"
  | "job_title"
  | "reporting_manager"
  | "date_of_joining"
  | "work_location"
  | "work_timezone"
  | "employment_type"
  | "employment_status";

const fields: { key: Field; label: string; type?: string }[] = [
  { key: "employee_code", label: "Employee ID" },
  { key: "department", label: "Department" },
  { key: "team", label: "Team" },
  { key: "job_title", label: "Job title / designation" },
  { key: "reporting_manager", label: "Reporting manager" },
  { key: "date_of_joining", label: "Date of joining", type: "date" },
  { key: "work_location", label: "Work location" },
  { key: "work_timezone", label: "Timezone" },
  { key: "employment_type", label: "Employment type" },
  { key: "employment_status", label: "Employment status" },
];

function show(value?: string | null) {
  return value?.trim() || "Not provided";
}

function duration(value?: string | null) {
  if (!value) return "Not available";

  const start = new Date(`${value.slice(0, 10)}T00:00:00`);
  const now = new Date();

  if (Number.isNaN(start.getTime()) || start > now) {
    return "Not available";
  }

  let years = now.getFullYear() - start.getFullYear();
  let months = now.getMonth() - start.getMonth();
  let days = now.getDate() - start.getDate();

  if (days < 0) {
    months--;
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  }

  if (months < 0) {
    years--;
    months += 12;
  }

  return `${years} years, ${months} months, ${days} days`;
}

export default function Employment({ user, employees }: Props) {
  const admin = user.role === "admin";

  const record = user.employeeId
    ? employees.find(
        (employee) =>
          String(employee.id) === String(user.employeeId)
      )
    : undefined;

  const [employee, setEmployee] = useState<Employee | undefined>(record);
  const [editing, setEditing] = useState<Field | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    setEmployee(record);
    setEditing(null);
  }, [record]);

  const tenure = useMemo(
    () => duration(employee?.date_of_joining),
    [employee?.date_of_joining]
  );

  function begin(field: Field) {
    if (!employee || !admin) return;

    const value = employee[field];

    setDraft(
      value == null
        ? ""
        : String(value).slice(
            0,
            field === "date_of_joining" ? 10 : undefined
          )
    );

    setEditing(field);
    setError("");
    setSuccess("");
  }

  async function save(field: Field) {
    if (!employee || saving) return;

    if (field === "employee_code" && !draft.trim()) {
      setError("Employee ID is required.");
      return;
    }

    if (field === "date_of_joining" && !draft) {
      setError("Date of joining is required.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const payload: Record<string, string | null> = {
        first_name: employee.first_name,
      };

      fields.forEach((item) => {
        const value =
          item.key === field ? draft : employee[item.key];

        payload[item.key] =
          value == null || String(value).trim() === ""
            ? null
            : String(value).trim();
      });

      const response = await fetch(
        `http://localhost:4000/api/employees/${employee.id}`,
        {
          method: "PUT",
          headers: authHeaders({
            "Content-Type": "application/json",
          }),
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to update employment details."
        );
      }

      setEmployee(data.employee as Employee);
      setEditing(null);

      setSuccess(
        `${fields.find((item) => item.key === field)?.label} updated successfully.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save changes."
      );
    } finally {
      setSaving(false);
    }
  }

  if (!employee) {
    return (
      <section className="profile-page">
        <div className="profile-empty-state">
          <h2>Employment details unavailable</h2>
          <p>
            Your employment record could not be found.
            Please contact your administrator.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="profile-page">
      <header className="profile-page-heading">
        <div>
          <span className="profile-eyebrow">
            WORKGUARD 360 / PERSONAL
          </span>
          <h1>Employment</h1>
          <p>
            {admin
              ? "View and manage employment information."
              : "Your employment record is view-only."}
          </p>
        </div>

        <span className="profile-page-code">EMPLOYMENT / 01</span>
      </header>

      {error && (
        <div className="profile-alert profile-alert-error">
          {error}
        </div>
      )}

      {success && (
        <div className="profile-alert profile-alert-success">
          {success}
        </div>
      )}

      <div className="profile-tenure-card">
        <div>
          <span>COMPANY SERVICE</span>
          <strong>{tenure}</strong>
          <small>
            Calculated from your joining date until today
          </small>
        </div>

        <div className="profile-tenure-mark">WG</div>
      </div>

      <div className="profile-content-card">
        <div className="profile-tab-content">
          <div className="profile-section-heading">
            <div>
              <span className="profile-section-index">
                01 / ORGANIZATION
              </span>
              <h3>Employment Details</h3>
              <p>
                {admin
                  ? "Administrators can edit each field separately."
                  : "Contact an administrator to request changes."}
              </p>
            </div>
          </div>

          <div className="profile-information-grid">
            {fields.map(({ key, label, type }) => (
              <div
                className="profile-information-item profile-inline-field"
                key={key}
              >
                <span>{label}</span>

                {editing === key ? (
                  <div className="profile-inline-editor">
                    {key === "employment_status" ? (
                      <select
                        value={draft}
                        onChange={(event) =>
                          setDraft(event.target.value)
                        }
                      >
                        <option value="active">Active</option>
                        <option value="on_leave">On leave</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    ) : (
                      <input
                        type={type || "text"}
                        value={draft}
                        onChange={(event) =>
                          setDraft(event.target.value)
                        }
                      />
                    )}

                    <div className="profile-inline-actions">
                      <button
                        type="button"
                        className="profile-primary-button"
                        disabled={saving}
                        onClick={() => void save(key)}
                      >
                        {saving ? "Saving..." : "Save"}
                      </button>

                      <button
                        type="button"
                        className="profile-secondary-button"
                        disabled={saving}
                        onClick={() => setEditing(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="profile-inline-value">
                    <strong>
                      {key === "date_of_joining" &&
                      employee[key]
                        ? new Date(
                            `${String(employee[key]).slice(0, 10)}T00:00:00`
                          ).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : show(employee[key] as string | null)}
                    </strong>

                    {admin && (
                      <button
                        type="button"
                        className="profile-inline-edit-button"
                        onClick={() => begin(key)}
                      >
                        ✎ Edit
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}