
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { Employee } from "../types/employee";
import type { LoggedInUser } from "./Login";
import { authHeaders } from "../utils/auth";
import "./AccountProfile.css";

interface Props {
  user: LoggedInUser;
  employees: Employee[];
  onLogout: () => void;
}

type FieldName = keyof Employee;
type FieldKind =
  | "text"
  | "email"
  | "tel"
  | "date"
  | "number"
  | "textarea"
  | "select";

type EmployeeWithPhoto = Employee & {
  age?: number | null;
  profile_photo_url?: string | null;
};

const EMPLOYEE_EDITABLE_FIELDS: FieldName[] = [
  "first_name",
  "middle_name",
  "last_name",
  "preferred_name",
  "date_of_birth",
  "age",
  "gender_identity",
  "marital_status",
  "email",
  "phone",
  "alternate_phone",
  "current_address",
  "permanent_address",
];

const ADMIN_EDITABLE_FIELDS: FieldName[] = [
  "employee_code",
  ...EMPLOYEE_EDITABLE_FIELDS,
  "department",
  "team",
  "job_title",
  "reporting_manager",
  "date_of_joining",
  "work_location",
  "work_timezone",
  "employment_type",
  "employment_status",
];

function display(value?: string | number | null): string {
  if (value === null || value === undefined || value === "") {
    return "Not provided";
  }

  return String(value).trim() || "Not provided";
}

function dateInputValue(value?: string | null): string {
  return value ? value.slice(0, 10) : "";
}

function formatDate(value?: string | null): string {
  if (!value) return "Not provided";

  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "U"
  );
}

function Field({
  label,
  value,
  editable,
  editing,
  kind = "text",
  draft,
  saving,
  onEdit,
  onChange,
  onSave,
  onCancel,
}: {
  label: string;
  value?: string | number | null;
  editable: boolean;
  editing: boolean;
  kind?: FieldKind;
  draft: string;
  saving: boolean;
  onEdit: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="profile-information-item profile-inline-field">
      <span>{label}</span>

      {editing ? (
        <div className="profile-inline-editor">
          {kind === "textarea" ? (
            <textarea
              rows={3}
              value={draft}
              onChange={(event) => onChange(event.target.value)}
            />
          ) : kind === "select" ? (
            <select
              value={draft}
              onChange={(event) => onChange(event.target.value)}
            >
              <option value="">Select gender</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
          ) : (
            <input
              type={kind}
              value={draft}
              onChange={(event) => onChange(event.target.value)}
              min={kind === "number" ? "0" : undefined}
              max={
                kind === "number"
                  ? "120"
                  : kind === "date"
                    ? new Date().toISOString().slice(0, 10)
                    : undefined
              }
              step={kind === "number" ? "1" : undefined}
            />
          )}

          <div className="profile-inline-actions">
            <button
              type="button"
              className="profile-primary-button"
              disabled={saving}
              onClick={onSave}
            >
              {saving ? "Saving..." : "Save"}
            </button>

            <button
              type="button"
              className="profile-secondary-button"
              disabled={saving}
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="profile-inline-value">
          <strong>
            {kind === "date"
              ? formatDate(value as string | null)
              : display(value)}
          </strong>

          {editable && (
            <button
              type="button"
              className="profile-inline-edit-button"
              onClick={onEdit}
            >
              ✎ Edit
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function AccountProfile({
  user,
  employees,
  onLogout,
}: Props) {
  const isAdmin = user.role === "admin";

  const employee = user.employeeId
    ? employees.find(
        (item) => String(item.id) === String(user.employeeId)
      )
    : undefined;

  const [localEmployee, setLocalEmployee] = useState<
    EmployeeWithPhoto | undefined
  >(employee as EmployeeWithPhoto | undefined);

  const [editingField, setEditingField] = useState<FieldName | null>(null);
  const [fieldDraft, setFieldDraft] = useState("");
  const [savingField, setSavingField] = useState(false);

  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");

  const photoInputRef = useRef<HTMLInputElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    setLocalEmployee(employee as EmployeeWithPhoto | undefined);
    setEditingField(null);
  }, [employee]);

  const employeeName = localEmployee
    ? [
        localEmployee.first_name,
        localEmployee.middle_name,
        localEmployee.last_name,
      ]
        .filter(Boolean)
        .join(" ")
    : user.username;

  const preferredName =
    localEmployee?.preferred_name?.trim() || employeeName;

  function beginEdit(field: FieldName, kind: FieldKind = "text") {
    if (!localEmployee) return;

    const value = localEmployee[field];

    setFieldDraft(
      kind === "date"
        ? dateInputValue(value as string | null)
        : value == null
          ? ""
          : String(value)
    );

    setEditingField(field);
    setProfileError("");
    setProfileSuccess("");
  }

  function cancelEdit() {
    setEditingField(null);
    setFieldDraft("");
  }

  async function saveField(field: FieldName) {
    if (!localEmployee || savingField) return;

    if (field === "first_name" && !fieldDraft.trim()) {
      setProfileError("First name is required.");
      return;
    }

    if (field === "age") {
      const age = Number(fieldDraft);

      if (
        fieldDraft.trim() === "" ||
        !Number.isInteger(age) ||
        age < 0 ||
        age > 120
      ) {
        setProfileError("Enter a valid age between 0 and 120.");
        return;
      }
    }

    if (!isAdmin && !EMPLOYEE_EDITABLE_FIELDS.includes(field)) {
      setProfileError("This field cannot be edited.");
      return;
    }

    setSavingField(true);
    setProfileError("");
    setProfileSuccess("");

    try {
      // Employee self-service updates only the selected field. This avoids
      // accidentally overwriting unrelated values with stale profile data.
      const payload: Record<string, string | number | null> = {};

      if (isAdmin) {
        // Preserve the existing admin endpoint's full-record requirements.
        ADMIN_EDITABLE_FIELDS.forEach((name) => {
          const current = name === field ? fieldDraft : localEmployee[name];
          if (name === "age") {
            // Age is not included in the admin update route's allowlist.
            return;
          }
          if (name === "date_of_birth" || name === "date_of_joining") {
            payload[name] = dateInputValue(current as string | null) || null;
          } else {
            payload[name] = current == null || String(current).trim() === ""
              ? null
              : String(current).trim();
          }
        });
      } else {
        payload[field] = field === "age"
          ? Number(fieldDraft)
          : field === "date_of_birth"
            ? (dateInputValue(fieldDraft) || null)
            : (fieldDraft.trim() || null);
      }

      const endpoint = isAdmin
        ? `http://localhost:4000/api/employees/${localEmployee.id}`
        : `http://localhost:4000/api/employees/${localEmployee.id}/profile`;

      const response = await fetch(endpoint, {
        method: "PUT",
        headers: authHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (response.status === 401) {
        onLogout();
        return;
      }

      if (response.status === 403) {
        throw new Error(
          data.message ||
            "You do not have permission to update this profile."
        );
      }

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to update this field."
        );
      }

      setLocalEmployee(data.employee as EmployeeWithPhoto);
      setEditingField(null);
      setFieldDraft("");

      setProfileSuccess(
        `${String(field).replace(/_/g, " ")} updated successfully.`
      );
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? error.message
          : "Unable to update this field."
      );
    } finally {
      setSavingField(false);
    }
  }

  async function handlePhotoUpload(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];

    if (!file || !localEmployee) return;

    if (!file.type.startsWith("image/")) {
      setProfileError("Please select an image file.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setProfileError("Photo must be 5 MB or smaller.");
      event.target.value = "";
      return;
    }

    setUploadingPhoto(true);
    setProfileError("");
    setProfileSuccess("");

    try {
      const formData = new FormData();
      formData.append("photo", file);

      const response = await fetch(
        `http://localhost:4000/api/employees/${localEmployee.id}/photo`,
        {
          method: "POST",
          headers: authHeaders(),
          body: formData,
        }
      );

      const data = await response.json();

      if (response.status === 401) {
        onLogout();
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to upload profile photo."
        );
      }

      setLocalEmployee(data.employee as EmployeeWithPhoto);
      setProfileSuccess("Profile photo updated successfully.");
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? error.message
          : "Unable to upload profile photo."
      );
    } finally {
      setUploadingPhoto(false);
      event.target.value = "";
    }
  }

  function renderField(
    label: string,
    field: FieldName,
    kind: FieldKind = "text"
  ) {
    const editable = isAdmin
      ? ADMIN_EDITABLE_FIELDS.includes(field)
      : EMPLOYEE_EDITABLE_FIELDS.includes(field);

    return (
      <Field
        key={field}
        label={label}
        value={localEmployee?.[field] as string | number | null | undefined}
        editable={editable}
        editing={editingField === field}
        kind={kind}
        draft={fieldDraft}
        saving={savingField}
        onEdit={() => beginEdit(field, kind)}
        onChange={setFieldDraft}
        onSave={() => void saveField(field)}
        onCancel={cancelEdit}
      />
    );
  }

  if (!localEmployee && !isAdmin) {
    return (
      <section className="profile-page">
        <div className="profile-empty-state">
          <span className="profile-empty-icon">!</span>
          <h2>Employee profile unavailable</h2>
          <p>
            We could not find your employee record. Please contact
            your administrator.
          </p>
        </div>
      </section>
    );
  }

  const photoUrl = localEmployee?.profile_photo_url
    ? localEmployee.profile_photo_url.startsWith("http")
      ? localEmployee.profile_photo_url
      : `http://localhost:4000${localEmployee.profile_photo_url}`
    : null;

  return (
    <section className="profile-page">
      <header className="profile-page-heading">
        <div>
          <span className="profile-eyebrow">
            WORKGUARD 360 / ACCOUNT
          </span>
          <h1>Employee Profile</h1>
          <p>Your personal information and contact details.</p>
        </div>

        <span className="profile-page-code">PROFILE / 01</span>
      </header>

      <section className="profile-overview-card">
        <div className="profile-avatar-wrap">
          <div className="profile-avatar">
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={`${preferredName} profile`}
              />
            ) : (
              initials(preferredName)
            )}
          </div>

          {localEmployee && (
            <>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={handlePhotoUpload}
              />

              <button
                type="button"
                className="profile-photo-upload-button"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
              >
                {uploadingPhoto
                  ? "Uploading..."
                  : localEmployee.profile_photo_url
                    ? "Change photo"
                    : "Upload photo"}
              </button>
            </>
          )}
        </div>

        <div className="profile-overview-details">
          <span className="profile-overview-kicker">
            {isAdmin ? "ADMINISTRATOR ACCOUNT" : "EMPLOYEE RECORD"}
          </span>

          <h2>{preferredName}</h2>

          <p>
            {localEmployee?.job_title ||
              (isAdmin
                ? "WorkGuard 360 Administrator"
                : "Employee")}
          </p>

          <div className="profile-overview-meta">
            <span>
              <i className="profile-meta-dot" />
              {localEmployee?.employment_status?.replace(/_/g, " ") ||
                (isAdmin ? "Administrator" : "Employee")}
            </span>

            {localEmployee?.employee_code && (
              <span>
                Employee ID: {localEmployee.employee_code}
              </span>
            )}

            {localEmployee?.department && (
              <span>{localEmployee.department}</span>
            )}
          </div>
        </div>
      </section>

      <div className="profile-content-card">
        <div className="profile-tab-content">
          {profileError && (
            <div className="profile-alert profile-alert-error">
              {profileError}
            </div>
          )}

          {profileSuccess && (
            <div className="profile-alert profile-alert-success">
              {profileSuccess}
            </div>
          )}

          {!localEmployee && isAdmin && (
            <div className="profile-empty-state">
              <h3>Administrator account</h3>
              <p>
                Employee-specific profile information does not apply
                to this account.
              </p>
            </div>
          )}

          {localEmployee && (
            <div className="profile-information-section profile-combined-section">

              <div className="profile-section-heading">
                <div>
                  <span className="profile-section-index">
                    01 / PERSONAL
                  </span>
                  <h3>Personal Information</h3>
                  <p>Your personal and identity details.</p>
                </div>
              </div>

              <div className="profile-information-grid">
                {renderField("First name", "first_name")}
                {renderField("Middle name", "middle_name")}

                {renderField("Last name", "last_name")}
                {renderField("Preferred name", "preferred_name")}

                {renderField("Date of birth", "date_of_birth", "date")}
                {renderField("Age", "age", "number")}

                {renderField("Gender", "gender_identity", "select")}
                {renderField("Marital status", "marital_status")}

                <div className="profile-information-item profile-information-item-full">
                  <span>Username</span>
                  <strong>{display(user.username)}</strong>
                </div>
              </div>

              <div className="profile-subsection">
                <h4 className="profile-subheading">
                  Contact Details
                </h4>

                <div className="profile-information-grid">
                  {renderField("Mobile number", "phone", "tel")}
                  {renderField("Alternate phone", "alternate_phone", "tel")}
                  {renderField("Registered email", "email", "email")}
                </div>
              </div>

              <div className="profile-subsection">
                <h4 className="profile-subheading">
                  Address Details
                </h4>

                <div className="profile-information-grid">
                  {renderField(
                    "Current / mailing address",
                    "current_address",
                    "textarea"
                  )}

                  {renderField(
                    "Permanent home address",
                    "permanent_address",
                    "textarea"
                  )}
                </div>
              </div>

            </div>
          )}
        </div>
      </div>

      <footer className="profile-footer-note">
        <span>WORKGUARD 360</span>
        <span>Workforce Management Portal</span>
      </footer>
    </section>
  );
}
