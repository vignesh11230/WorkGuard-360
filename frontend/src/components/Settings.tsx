import { useState } from "react";
import type { FormEvent } from "react";
import { authHeaders } from "../utils/auth";

interface Props {
  onLogout: () => void;
}

export default function Settings({ onLogout }: Props) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (newPassword.length < 12) {
      setError("New password must contain at least 12 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(
        "http://localhost:4000/api/auth/change-password",
        {
          method: "PATCH",
          headers: authHeaders({
            "Content-Type": "application/json",
          }),
          body: JSON.stringify({
            currentPassword,
            newPassword,
          }),
        }
      );

      const data = await response.json();

      if (response.status === 401 || response.status === 403) {
        onLogout();
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to change password."
        );
      }

      setSuccess(
        "Password changed successfully. Please sign in again."
      );

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      window.setTimeout(onLogout, 1500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to change password."
      );
    } finally {
      setSaving(false);
    }
  }

  function passwordField(
    id: string,
    label: string,
    value: string,
    setValue: (value: string) => void,
    visible: boolean,
    toggle: () => void,
    autocomplete: string
  ) {
    return (
      <label className="profile-edit-field" htmlFor={id}>
        <span>{label}</span>

        <div className="profile-password-input">
          <input
            id={id}
            type={visible ? "text" : "password"}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete={autocomplete}
            minLength={id === "current-password" ? undefined : 12}
            required
          />

          <button
            type="button"
            className="profile-password-toggle"
            onClick={toggle}
          >
            {visible ? "Hide" : "Show"}
          </button>
        </div>
      </label>
    );
  }

  return (
    <section className="profile-page">
      <header className="profile-page-heading">
        <div>
          <span className="profile-eyebrow">
            WORKGUARD 360 / PERSONAL
          </span>
          <h1>Settings</h1>
          <p>Manage your account preferences and password.</p>
        </div>

        <span className="profile-page-code">SETTINGS / 01</span>
      </header>

      <div className="profile-content-card">
        <div className="profile-tab-content">
          <div className="profile-section-heading">
            <div>
              <span className="profile-section-index">
                01 / ACCOUNT
              </span>
              <h3>Change Password</h3>
              <p>Your current password is never displayed.</p>
            </div>
          </div>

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

          <form onSubmit={submit}>
            <div className="profile-password-grid">
              {passwordField(
                "current-password",
                "Current password",
                currentPassword,
                setCurrentPassword,
                showCurrent,
                () => setShowCurrent((value) => !value),
                "current-password"
              )}

              {passwordField(
                "new-password",
                "New password",
                newPassword,
                setNewPassword,
                showNew,
                () => setShowNew((value) => !value),
                "new-password"
              )}

              {passwordField(
                "confirm-password",
                "Confirm new password",
                confirmPassword,
                setConfirmPassword,
                showConfirm,
                () => setShowConfirm((value) => !value),
                "new-password"
              )}
            </div>

            <div className="profile-password-footer">
              <p>
                Use at least 12 characters. You will need to sign in
                again after changing your password.
              </p>

              <button
                type="submit"
                className="profile-primary-button"
                disabled={saving}
              >
                {saving ? "Updating..." : "Update password"}
              </button>
            </div>
          </form>

          <div className="profile-forgot-note">
            <strong>Forgot your password?</strong>
            <p>
              Password recovery using mobile OTP is not enabled
              until the OTP service is configured.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}