
import { useEffect, useState } from "react";
import type { Employee } from "../types/employee";

const API_URL = "http://localhost:4000/api/attendance";

type AttendanceStatus = "present" | "absent" | "leave" | "half_day";

interface AttendanceRecord {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in: string | null;
  check_out: string | null;
  status: AttendanceStatus;
  notes: string | null;
}

interface AttendanceProps {
  employees: Employee[];
}

interface AttendanceDraft {
  status: AttendanceStatus | "";
  check_in: string;
  check_out: string;
  notes: string;
}

function getToday(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getTime(value: string | null): string {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
}

function Attendance({ employees }: AttendanceProps) {
  const [selectedDate, setSelectedDate] = useState(getToday());
  const [attendance, setAttendance] = useState<
    Record<string, AttendanceDraft>
  >({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function fetchAttendance() {
      setLoading(true);
      setError("");
      setSuccess("");

      try {
        const response = await fetch(
          `${API_URL}?date=${encodeURIComponent(selectedDate)}`
        );

        const data: {
          success: boolean;
          attendance: AttendanceRecord[];
          message?: string;
        } = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load attendance.");
        }

        const drafts: Record<string, AttendanceDraft> = {};

        data.attendance.forEach((record) => {
          drafts[record.employee_id] = {
            status: record.status,
            check_in: getTime(record.check_in),
            check_out: getTime(record.check_out),
            notes: record.notes ?? "",
          };
        });

        if (!cancelled) {
          setAttendance(drafts);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load attendance."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchAttendance();

    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  function updateDraft(
    employeeId: string,
    field: keyof AttendanceDraft,
    value: string
  ) {
    setAttendance((previous) => ({
      ...previous,
      [employeeId]: {
        status: previous[employeeId]?.status ?? "",
        check_in: previous[employeeId]?.check_in ?? "",
        check_out: previous[employeeId]?.check_out ?? "",
        notes: previous[employeeId]?.notes ?? "",
        [field]: value,
      },
    }));
  }

  async function saveAttendance(employeeId: string) {
    const draft = attendance[employeeId];

    if (!draft?.status) {
      setError("Please select an attendance status.");
      return;
    }

    if (
      draft.status === "present" &&
      draft.check_in &&
      draft.check_out &&
      draft.check_out < draft.check_in
    ) {
      setError("Check-out time cannot be earlier than check-in time.");
      return;
    }

    setSavingId(employeeId);
    setError("");
    setSuccess("");

    const makeTimestamp = (time: string) =>
      time ? `${selectedDate}T${time}:00` : null;

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          employee_id: employeeId,
          attendance_date: selectedDate,
          status: draft.status,
          check_in:
            draft.status === "present" || draft.status === "half_day"
              ? makeTimestamp(draft.check_in)
              : null,
          check_out:
            draft.status === "present" || draft.status === "half_day"
              ? makeTimestamp(draft.check_out)
              : null,
          notes: draft.notes,
        }),
      });

      const data: { success: boolean; message?: string } =
        await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to save attendance.");
      }

      setSuccess("Attendance saved successfully!");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save attendance."
      );
    } finally {
      setSavingId(null);
    }
  }

  const counts = {
    present: 0,
    absent: 0,
    leave: 0,
    half_day: 0,
  };

  Object.values(attendance).forEach((record) => {
    if (record.status) {
      counts[record.status]++;
    }
  });

  return (
    <section className="attendance-section">
      <div className="section-heading">
        <div>
          <h2>Attendance Management</h2>
          <p>Record and manage daily employee attendance.</p>
        </div>
      </div>

      <div className="attendance-date-filter">
        <label htmlFor="attendance-date">Select Date</label>
        <input
          id="attendance-date"
          type="date"
          value={selectedDate}
          onChange={(event) => setSelectedDate(event.target.value)}
        />
      </div>

      <div className="attendance-summary">
        <div className="attendance-stat present">
          <span>Present</span>
          <strong>{counts.present}</strong>
        </div>

        <div className="attendance-stat absent">
          <span>Absent</span>
          <strong>{counts.absent}</strong>
        </div>

        <div className="attendance-stat leave">
          <span>Leave</span>
          <strong>{counts.leave}</strong>
        </div>

        <div className="attendance-stat half-day">
          <span>Half Day</span>
          <strong>{counts.half_day}</strong>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}
      {success && <p className="success-message">{success}</p>}

      {loading ? (
        <p className="info-message">Loading attendance...</p>
      ) : employees.length === 0 ? (
        <p className="empty-message">
          Add employees before recording attendance.
        </p>
      ) : (
        <div className="table-wrapper">
          <table className="attendance-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Department</th>
                <th>Status</th>
                <th>Check In</th>
                <th>Check Out</th>
                <th>Notes</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {employees.map((employee) => {
                const draft = attendance[employee.id] ?? {
                  status: "",
                  check_in: "",
                  check_out: "",
                  notes: "",
                };

                return (
                  <tr key={employee.id}>
                    <td>
                      <strong>
                        {employee.first_name} {employee.last_name ?? ""}
                      </strong>
                      <small>{employee.employee_code}</small>
                    </td>

                    <td>{employee.department || "—"}</td>

                    <td>
                      <select
                        value={draft.status}
                        onChange={(event) =>
                          updateDraft(
                            employee.id,
                            "status",
                            event.target.value
                          )
                        }
                      >
                        <option value="">Select status</option>
                        <option value="present">Present</option>
                        <option value="absent">Absent</option>
                        <option value="leave">Leave</option>
                        <option value="half_day">Half Day</option>
                      </select>
                    </td>

                    <td>
                      <input
                        type="time"
                        value={draft.check_in}
                        disabled={
                          draft.status === "absent" ||
                          draft.status === "leave"
                        }
                        onChange={(event) =>
                          updateDraft(
                            employee.id,
                            "check_in",
                            event.target.value
                          )
                        }
                      />
                    </td>

                    <td>
                      <input
                        type="time"
                        value={draft.check_out}
                        disabled={
                          draft.status === "absent" ||
                          draft.status === "leave"
                        }
                        onChange={(event) =>
                          updateDraft(
                            employee.id,
                            "check_out",
                            event.target.value
                          )
                        }
                      />
                    </td>

                    <td>
                      <input
                        type="text"
                        placeholder="Optional notes"
                        value={draft.notes}
                        onChange={(event) =>
                          updateDraft(
                            employee.id,
                            "notes",
                            event.target.value
                          )
                        }
                      />
                    </td>

                    <td>
                      <button
                        type="button"
                        className="save-attendance-button"
                        disabled={savingId === employee.id}
                        onClick={() => void saveAttendance(employee.id)}
                      >
                        {savingId === employee.id ? "Saving..." : "Save"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default Attendance;
