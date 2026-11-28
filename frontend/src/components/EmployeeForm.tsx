
import { useState, useRef, useEffect } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { EmployeeFormData } from "../types/employee";
import "./EmployeeForm.css";

interface EmployeeFormProps {
  form: EmployeeFormData;
  saving: boolean;
  isEditing: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}

const PRODUCTION_DEPARTMENTS = [
  { code: "SALES", name: "Sales" },
  { code: "DESIGN", name: "Artwork" },
  { code: "SAMPLING", name: "Sample & Approval" },
  { code: "PLANNING", name: "Planning" },
  { code: "PROCUREMENT", name: "Purchase & Materials" },
  { code: "PRINTING", name: "Printing" },
  { code: "FINISHING", name: "In-House" },
  { code: "QUALITY", name: "Quality Checking" },
  { code: "DISPATCH", name: "Packing & Delivery" },
  { code: "ACCOUNTS", name: "Accounts" },
];

const DEPARTMENT_ALIASES: Record<string, string> = {
  DESIGNING: "DESIGN",
  PACKING: "DISPATCH",

  // Legacy department name compatibility
  "SALES & MARKETING": "SALES",
  "DESIGN & ARTWORK": "DESIGN",
  "SAMPLING & CLIENT APPROVAL": "SAMPLING",
  "PRODUCTION PLANNING": "PLANNING",
  "PROCUREMENT & MATERIALS": "PROCUREMENT",
  "QUALITY CONTROL": "QUALITY",
  "PACKING & DISPATCH": "DISPATCH",
  "ACCOUNTS & FINANCE": "ACCOUNTS",
};

function normalizeDepartment(value: string): string {
  const trimmed = value.trim();
  const upper = trimmed.toUpperCase();

  const code = DEPARTMENT_ALIASES[upper] || upper;

  const match = PRODUCTION_DEPARTMENTS.find(
    (department) =>
      department.code === code ||
      department.name.toUpperCase() === upper
  );

  return match ? match.name : trimmed;
}

function EmployeeForm({
  form,
  saving,
  isEditing,
  onChange,
  onSubmit,
  onCancel,
}: EmployeeFormProps) {
  const [departmentOpen, setDepartmentOpen] =
    useState(false);

  const departmentRef = useRef<HTMLDivElement>(null);
  const departmentButtonRef = useRef<HTMLButtonElement>(null);

  const selectedDepartments = Array.from(
    new Set(
      (form.department || "")
        .split(",")
        .map(normalizeDepartment)
        .filter(Boolean)
    )
  );

  const availableDepartments = Array.from(
    new Set([
      ...PRODUCTION_DEPARTMENTS.map(
        (department) => department.name
      ),
      ...selectedDepartments,
    ])
  );

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        departmentRef.current &&
        !departmentRef.current.contains(event.target as Node)
      ) {
        setDepartmentOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        departmentOpen
      ) {
        setDepartmentOpen(false);
        departmentButtonRef.current?.focus();
      }
    }

    document.addEventListener(
      "mousedown",
      handleOutsideClick
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [departmentOpen]);

  function toggleDepartment(department: string) {
    const updated = selectedDepartments.includes(department)
      ? selectedDepartments.filter(
          (item) => item !== department
        )
      : [...selectedDepartments, department];

    const field = {
      name: "department",
      value: updated.join(", "),
      type: "text",
    };

    onChange({
      target: field,
      currentTarget: field,
    } as ChangeEvent<HTMLInputElement>);
  }

  const initials = [form.first_name, form.last_name]
    .map((name) => name?.trim().charAt(0) ?? "")
    .join("")
    .toUpperCase();

  return (
    <form
      className="employee-form"
      onSubmit={onSubmit}
    >
      <header className="employee-form__header">
        <div className="employee-form__heading">
          <span className="employee-form__eyebrow">
            EMPLOYEE MANAGEMENT
          </span>

          <h2>
            {isEditing ? "Edit Staff" : "Create Staff"}
          </h2>

          <p>
            {isEditing
              ? "Update employee information and employment details."
              : "Add a new team member to your organization."}
          </p>
        </div>

        <div className="employee-form__header-actions">
          <button
            className="employee-form__button employee-form__button--secondary"
            type="button"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>

          <button
            className="employee-form__button employee-form__button--primary"
            type="submit"
            disabled={saving}
          >
            {saving
              ? "Saving..."
              : isEditing
                ? "Update Staff"
                : "Save Staff"}
          </button>
        </div>
      </header>

      <div className="employee-form__content">
        <aside className="employee-form__profile">
          <div
            className="employee-form__avatar"
            aria-label="Employee avatar placeholder"
          >
            {initials ? (
              <span>{initials}</span>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M4.5 20c.5-4.1 3.2-6 7.5-6s7 1.9 7.5 6" />
              </svg>
            )}
          </div>

          <h3>
            {form.first_name.trim() ||
            form.last_name.trim()
              ? `${form.first_name} ${form.last_name}`.trim()
              : "Staff Profile"}
          </h3>

          <p>
            {form.job_title.trim() || "Employee details"}
          </p>

          <div className="employee-form__profile-note">
            Profile photo support can be added later.
          </div>
        </aside>

        <div className="employee-form__fields">

          {/* PERSONAL INFORMATION */}

          <section className="employee-form__section">
            <div className="employee-form__section-heading">
              <span className="employee-form__section-icon">
                01
              </span>

              <div>
                <h3>Personal Information</h3>
                <p>Basic contact and identity details</p>
              </div>
            </div>

            <div className="employee-form__grid">
              <label className="employee-form__field">
                <span className="employee-form__label">
                  First Name <b>*</b>
                </span>

                <input
                  name="first_name"
                  value={form.first_name}
                  onChange={onChange}
                  placeholder="Enter first name"
                  autoComplete="given-name"
                  required
                />
              </label>

              <label className="employee-form__field">
                Last Name

                <input
                  name="last_name"
                  value={form.last_name}
                  onChange={onChange}
                  placeholder="Enter last name"
                  autoComplete="family-name"
                />
              </label>

              <label className="employee-form__field">
                Email Address

                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={onChange}
                  placeholder="name@company.com"
                  autoComplete="email"
                />
              </label>

              <label className="employee-form__field">
                Phone Number

                <input
                  type="tel"
                  name="phone"
                  value={form.phone}
                  onChange={onChange}
                  placeholder="Enter phone number"
                  autoComplete="tel"
                />
              </label>
            </div>
          </section>

          {/* EMPLOYMENT INFORMATION */}

          <section className="employee-form__section">
            <div className="employee-form__section-heading">
              <span className="employee-form__section-icon">
                02
              </span>

              <div>
                <h3>Employment Information</h3>
                <p>Role and organizational details</p>
              </div>
            </div>

            <div className="employee-form__grid">
              <label className="employee-form__field">
                <span className="employee-form__label">
                  Employee Code <b>*</b>
                </span>

                <input
                  name="employee_code"
                  value={form.employee_code}
                  onChange={onChange}
                  placeholder="e.g. EMP002"
                  required
                />
              </label>

              {/* MULTIPLE DEPARTMENT SELECTOR */}

              <div className="employee-form__field">
                <span className="employee-form__label">
                  Department
                </span>

                <div
                  ref={departmentRef}
                  className="employee-department"
                  onBlur={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget
                      )
                    ) {
                      setDepartmentOpen(false);
                    }
                  }}
                >
                  <button
                    ref={departmentButtonRef}
                    type="button"
                    disabled={saving}
                    aria-label="Select departments"
                    aria-expanded={departmentOpen}
                    aria-controls="employee-department-menu"
                    className={
                      `employee-department__trigger ${
                        departmentOpen ? "is-open" : ""
                      }`
                    }
                    onClick={() =>
                      setDepartmentOpen(
                        (previous) => !previous
                      )
                    }
                  >
                    <span
                      className={
                        selectedDepartments.length
                          ? "employee-department__value"
                          : "employee-department__placeholder"
                      }
                    >
                      {selectedDepartments.length
                        ? selectedDepartments.join(", ")
                        : "Select departments"}
                    </span>

                    <svg
                      className="employee-department__chevron"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>

                  {departmentOpen && !saving && (
                    <div
                      id="employee-department-menu"
                      className="employee-department__menu"
                      role="group"
                      aria-label="Available departments"
                    >
                      <div className="employee-department__menu-header">
                        <span>Select departments</span>

                        <span className="employee-department__count">
                          {selectedDepartments.length} selected
                        </span>
                      </div>

                      <div className="employee-department__options">
                        {availableDepartments.map(
                          (department) => {
                            const selected =
                              selectedDepartments.includes(
                                department
                              );

                            return (
                              <button
                                key={department}
                                type="button"
                                aria-pressed={selected}
                                className={
                                  `employee-department__option ${
                                    selected ? "is-selected" : ""
                                  }`
                                }
                                onClick={() =>
                                  toggleDepartment(department)
                                }
                              >
                                <span>{department}</span>

                                {selected && (
                                  <svg
                                    width="17"
                                    height="17"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="m5 12 4 4L19 6" />
                                  </svg>
                                )}
                              </button>
                            );
                          }
                        )}
                      </div>

                      <div className="employee-department__menu-footer">
                        <button
                          type="button"
                          className="employee-department__done"
                          onClick={() => {
                            setDepartmentOpen(false);
                            departmentButtonRef.current?.focus();
                          }}
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* JOB TITLE */}

              <label className="employee-form__field">
                Job Title

                <input
                  name="job_title"
                  value={form.job_title}
                  onChange={onChange}
                  placeholder="e.g. Software Developer"
                />
              </label>

              {/* DATE OF JOINING */}

              <label className="employee-form__field">
                <span className="employee-form__label">
                  Date of Joining <b>*</b>
                </span>

                <input
                  type="date"
                  name="date_of_joining"
                  value={form.date_of_joining}
                  onChange={onChange}
                  required
                />
              </label>
            </div>
          </section>
        </div>
      </div>

      <footer className="employee-form__footer">
        <span>
          <span className="employee-form__required">
            *
          </span>{" "}
          Required fields
        </span>

        <div className="employee-form__footer-actions">
          <button
            className="employee-form__button employee-form__button--secondary"
            type="button"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>

          <button
            className="employee-form__button employee-form__button--primary"
            type="submit"
            disabled={saving}
          >
            {saving
              ? "Saving..."
              : isEditing
                ? "Update Staff"
                : "Save Staff"}
          </button>
        </div>
      </footer>
    </form>
  );
}

export default EmployeeForm;
