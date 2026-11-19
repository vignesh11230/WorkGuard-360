import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { authHeaders } from "../utils/auth";
import type { LoggedInUser } from "./Login";

const API_URL = "http://localhost:4000/api/holidays";

interface CompanyHoliday {
  id: string;
  holiday_date: string;
  holiday_name: string;
}

interface CompanyHolidayManagerProps {
  user: LoggedInUser;
}

function CompanyHolidayManager({ user }: CompanyHolidayManagerProps) {
  const isAdmin = user.role === "admin";
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayName, setHolidayName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(API_URL, {
        headers: authHeaders(),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to load holidays.");
      }

      setHolidays(data.holidays ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load holidays."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays]);

  function resetForm() {
    setHolidayDate("");
    setHolidayName("");
    setEditingId(null);
  }

  function startEditing(holiday: CompanyHoliday) {
    if (!isAdmin) return;
    setEditingId(holiday.id);
    setHolidayDate(String(holiday.holiday_date).slice(0, 10));
    setHolidayName(holiday.holiday_name);
    setError("");
    setSuccess("");
  }

  async function saveHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;

    if (!holidayDate || !holidayName.trim()) {
      setError("Please enter a holiday date and name.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    const isEditing = editingId !== null;

    try {
      const response = await fetch(
        isEditing ? `${API_URL}/${editingId}` : API_URL,
        {
          method: isEditing ? "PUT" : "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            holiday_date: holidayDate,
            holiday_name: holidayName.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message ||
            (isEditing ? "Unable to update holiday." : "Unable to add holiday.")
        );
      }

      resetForm();
      setSuccess(
        isEditing
          ? "Company holiday updated successfully."
          : "Company holiday added successfully."
      );
      await loadHolidays();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save holiday."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteHoliday(id: string) {
    if (!isAdmin) return;

    if (!window.confirm("Are you sure you want to delete this holiday?")) {
      return;
    }

    setError("");
    setSuccess("");

    try {
      const response = await fetch(`${API_URL}/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to delete holiday.");
      }

      if (editingId === id) resetForm();
      setSuccess("Company holiday deleted successfully.");
      await loadHolidays();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete holiday."
      );
    }
  }

  return (
    <section className="company-holiday-manager">
      <div className="company-holiday-heading">
        <div>
          <h3>Company Holidays</h3>
          <p>
            {isAdmin
              ? "Manage official company holidays."
              : "View official company holidays."}
          </p>
        </div>

        <button
          type="button"
          className="holiday-refresh-button"
          onClick={() => void loadHolidays()}
          disabled={loading}
        >
          ↻ Refresh
        </button>
      </div>

      {isAdmin && (
        <form className="holiday-add-form" onSubmit={saveHoliday}>
          <div>
            <label htmlFor="holiday-name">Holiday Name</label>
            <input
              id="holiday-name"
              type="text"
              placeholder="Example: Diwali"
              maxLength={150}
              value={holidayName}
              onChange={(event) => setHolidayName(event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="holiday-date">Holiday Date</label>
            <input
              id="holiday-date"
              type="date"
              value={holidayDate}
              onChange={(event) => setHolidayDate(event.target.value)}
            />
          </div>

          <button
            type="submit"
            className="holiday-add-button"
            disabled={saving}
          >
            {saving
              ? editingId
                ? "Updating..."
                : "Adding..."
              : editingId
                ? "Update Holiday"
                : "+ Add Holiday"}
          </button>

          {editingId && (
            <button
              type="button"
              className="holiday-refresh-button"
              onClick={resetForm}
              disabled={saving}
            >
              Cancel Edit
            </button>
          )}
        </form>
      )}

      {error && <p className="error-message">{error}</p>}
      {success && <p className="success-message">{success}</p>}

      <div className="company-holiday-list">
        <h4>Saved Holidays ({holidays.length})</h4>

        {loading ? (
          <p>Loading holidays...</p>
        ) : holidays.length === 0 ? (
          <p className="holiday-empty">No company holidays added yet.</p>
        ) : (
          holidays.map((holiday) => (
            <div className="company-holiday-item" key={holiday.id}>
              <div>
                <strong>{holiday.holiday_name}</strong>
                <small>
                  {new Date(`${holiday.holiday_date}T12:00:00`).toLocaleDateString(
                    "en-IN",
                    {
                      day: "2-digit",
                      month: "long",
                      year: "numeric",
                    }
                  )}
                </small>
              </div>

              {isAdmin && (
                <div className="holiday-item-actions">
                  <button
                    type="button"
                    className="holiday-refresh-button"
                    onClick={() => startEditing(holiday)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="holiday-delete-button"
                    onClick={() => void deleteHoliday(holiday.id)}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}

export default CompanyHolidayManager;
