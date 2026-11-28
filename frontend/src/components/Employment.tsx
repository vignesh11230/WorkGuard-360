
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

const API_URL = "http://localhost:4000/api/employees";

const DEPARTMENT_NAMES: Record<string, string> = {
  SALES: "Sales",
  DESIGN: "Artwork",
  DESIGNING: "Artwork",
  SAMPLING: "Sample & Approval",
  PLANNING: "Planning",
  PROCUREMENT: "Purchase & Materials",
  PRINTING: "Printing",
  FINISHING: "In-House",
  QUALITY: "Quality Checking",
  DISPATCH: "Packing & Delivery",
  PACKING: "Packing & Delivery",
  ACCOUNTS: "Accounts",

  // Current department names
  ARTWORK: "Artwork",
  "SAMPLE & APPROVAL": "Sample & Approval",
  "PURCHASE & MATERIALS": "Purchase & Materials",
  "IN-HOUSE": "In-House",
  "QUALITY CHECKING": "Quality Checking",
  "PACKING & DELIVERY": "Packing & Delivery",

  // Legacy department compatibility
  "SALES & MARKETING": "Sales",
  "DESIGN & ARTWORK": "Artwork",
  "SAMPLING & CLIENT APPROVAL": "Sample & Approval",
  "PRODUCTION PLANNING": "Planning",
  "PROCUREMENT & MATERIALS": "Purchase & Materials",
  "QUALITY CONTROL": "Quality Checking",
  "PACKING & DISPATCH": "Packing & Delivery",
  "ACCOUNTS & FINANCE": "Accounts",
};

const fields: {
  key: Field;
  label: string;
  type?: string;
}[] = [
  { key: "employee_code", label: "Employee ID" },
  { key: "department", label: "Departments" },
  { key: "team", label: "Team" },
  { key: "job_title", label: "Job title / designation" },
  { key: "reporting_manager", label: "Reporting manager" },
  {
    key: "date_of_joining",
    label: "Date of joining",
    type: "date",
  },
  { key: "work_location", label: "Work location" },
  { key: "work_timezone", label: "Timezone" },
  { key: "employment_type", label: "Employment type" },
  { key: "employment_status", label: "Employment status" },
];

function show(value?: string | null) {
  return value?.trim() || "Not provided";
}

function formatDepartments(value?: string | null): string {
  if (!value?.trim()) {
    return "Not provided";
  }

  const departments = value
    .split(",")
    .map((department) => department.trim())
    .filter(Boolean)
    .map(
      (department) =>
        DEPARTMENT_NAMES[department.toUpperCase()] ||
        department
    );

  const uniqueDepartments = Array.from(
    new Map(
      departments.map((department) => [
        department.toLowerCase(),
        department,
      ])
    ).values()
  );

  return uniqueDepartments.join(", ") || "Not provided";
}

function duration(value?: string | null) {
  if (!value) return "Not available";

  const start = new Date(
    `${value.slice(0, 10)}T00:00:00`
  );

  const now = new Date();

  if (
    Number.isNaN(start.getTime()) ||
    start > now
  ) {
    return "Not available";
  }

  let years =
    now.getFullYear() - start.getFullYear();

  let months =
    now.getMonth() - start.getMonth();

  let days =
    now.getDate() - start.getDate();

  if (days < 0) {
    months--;

    days += new Date(
      now.getFullYear(),
      now.getMonth(),
      0
    ).getDate();
  }

  if (months < 0) {
    years--;
    months += 12;
  }

  return `${years} years, ${months} months, ${days} days`;
}

export default function Employment({
  user,
  employees,
}: Props) {
  const admin = user.role === "admin";

  const employeeId = user.employeeId
    ? String(user.employeeId)
    : "";

  const record = employeeId
    ? employees.find(
        (employee) =>
          String(employee.id) === employeeId
      )
    : undefined;

  const [employee, setEmployee] = useState<
    Employee | undefined
  >(record);

  const [editing, setEditing] =
    useState<Field | null>(null);

  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [loading, setLoading] = useState(
    !record && Boolean(employeeId)
  );

  const [refreshError, setRefreshError] =
    useState("");

  // Reset when the logged-in employee changes.

  useEffect(() => {
    setEmployee(undefined);
    setEditing(null);
    setError("");
    setSuccess("");
    setRefreshError("");
    setLoading(Boolean(employeeId));
  }, [employeeId]);

  // Use parent employee data as an initial fallback.

  useEffect(() => {
    if (record) {
      setEmployee((current) =>
        current &&
        String(current.id) === String(record.id)
          ? current
          : record
      );

      setLoading(false);
    }
  }, [record]);

  // Fetch the latest employee record directly
  // from the authenticated backend.
  //
  // Refresh automatically every 15 seconds.
  // Also refresh when returning to the browser tab.

  useEffect(() => {
    if (!employeeId) {
      setLoading(false);
      return;
    }

    if (editing || saving) {
      return;
    }

    let active = true;
    let requestRunning = false;

    const controller = new AbortController();

    async function refreshEmployee() {
      if (!active || requestRunning) return;

      requestRunning = true;

      try {
        const response = await fetch(API_URL, {
          method: "GET",
          headers: authHeaders(),
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.message ||
              "Unable to refresh employment details."
          );
        }

        const employeeList: Employee[] =
          Array.isArray(data.employees)
            ? data.employees
            : [];

        const latestEmployee = employeeList.find(
          (item) =>
            String(item.id) === employeeId
        );

        if (!active) return;

        setEmployee(latestEmployee);
        setRefreshError("");
      } catch (err) {
        if (!active || controller.signal.aborted) {
          return;
        }

        setRefreshError(
          "Unable to refresh employment details. Displayed information may not be current."
        );

        console.error(
          "Employment refresh failed:",
          err
        );
      } finally {
        requestRunning = false;

        if (active) {
          setLoading(false);
        }
      }
    }

    function handleFocus() {
      void refreshEmployee();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void refreshEmployee();
      }
    }

    void refreshEmployee();

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshEmployee();
      }
    }, 15000);

    window.addEventListener(
      "focus",
      handleFocus
    );

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange
    );

    return () => {
      active = false;

      controller.abort();

      window.clearInterval(interval);

      window.removeEventListener(
        "focus",
        handleFocus
      );

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );
    };
  }, [employeeId, editing, saving]);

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
            field === "date_of_joining"
              ? 10
              : undefined
          )
    );

    setEditing(field);
    setError("");
    setSuccess("");
  }

  async function save(field: Field) {
    if (!employee || saving || !admin) return;

    if (
      field === "employee_code" &&
      !draft.trim()
    ) {
      setError("Employee ID is required.");
      return;
    }

    if (
      field === "date_of_joining" &&
      !draft
    ) {
      setError("Date of joining is required.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const payload: Record<
        string,
        string | null
      > = {
        first_name: employee.first_name,
      };

      fields.forEach((item) => {
        const value =
          item.key === field
            ? draft
            : employee[item.key];

        payload[item.key] =
          value == null ||
          String(value).trim() === ""
            ? null
            : String(value).trim();
      });

      const response = await fetch(
        `${API_URL}/${employee.id}`,
        {
          method: "PUT",
          headers: authHeaders({
            "Content-Type": "application/json",
          }),
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Unable to update employment details."
        );
      }

      setEmployee(data.employee as Employee);
      setEditing(null);

      setSuccess(
        `${
          fields.find(
            (item) => item.key === field
          )?.label
        } updated successfully.`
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

  function displayField(
    key: Field,
    currentEmployee: Employee
  ): string {
    const value = currentEmployee[key];

    if (key === "department") {
      return formatDepartments(
        value as string | null
      );
    }

    if (key === "date_of_joining" && value) {
      const date = new Date(
        `${String(value).slice(0, 10)}T00:00:00`
      );

      if (!Number.isNaN(date.getTime())) {
        return date.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });
      }
    }

    return show(
      value == null ? null : String(value)
    );
  }

  if (loading && !employee) {
    return (
      <section className="profile-page">
        <div className="profile-empty-state">
          <h2>Loading employment details...</h2>

          <p>
            Retrieving your latest employment record.
          </p>
        </div>
      </section>
    );
  }

  if (!employee) {
    return (
      <section className="profile-page">
        <div className="profile-empty-state">
          <h2>Employment details unavailable</h2>

          <p>
            {refreshError ||
              "Your employment record could not be found. Please contact your administrator."}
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

        <span className="profile-page-code">
          EMPLOYMENT / 01
        </span>
      </header>

      {error && (
        <div className="profile-alert profile-alert-error">
          {error}
        </div>
      )}

      {refreshError && (
        <div className="profile-alert profile-alert-error">
          {refreshError}
        </div>
      )}

      {success && (
        <div className="profile-alert profile-alert-success">
          {success}
        </div>
      )}

      {/* COMPANY SERVICE */}

      <div className="profile-tenure-card">
        <div>
          <span>COMPANY SERVICE</span>

          <strong>{tenure}</strong>

          <small>
            Calculated from your joining date until today
          </small>
        </div>

        <div className="profile-tenure-mark">
          WG
        </div>
      </div>

      {/* EMPLOYMENT DETAILS */}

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
                style={
                  key === "department"
                    ? {
                        minWidth: 0,
                        borderColor: "#c5d9fa",
                        background: "#f5f8ff",
                      }
                    : undefined
                }
              >
                <span>{label}</span>

                {editing === key && admin ? (
                  <div className="profile-inline-editor">
                    {key === "employment_status" ? (
                      <select
                        value={draft}
                        onChange={(event) =>
                          setDraft(event.target.value)
                        }
                      >
                        <option value="active">
                          Active
                        </option>

                        <option value="on_leave">
                          On leave
                        </option>

                        <option value="inactive">
                          Inactive
                        </option>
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
                  <div
                    className="profile-inline-value"
                    style={
                      key === "department"
                        ? {
                            minWidth: 0,
                            alignItems: "flex-start",
                          }
                        : undefined
                    }
                  >
                    <strong
                      style={
                        key === "department"
                          ? {
                              color: "#1769e0",
                              whiteSpace: "normal",
                              overflowWrap: "anywhere",
                              lineHeight: 1.7,
                              minWidth: 0,
                            }
                          : undefined
                      }
                    >
                      {displayField(key, employee)}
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
