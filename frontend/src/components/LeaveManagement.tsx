import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Employee } from "../types/employee";
import type { LoggedInUser } from "./Login";
import { authHeaders } from "../utils/auth";
import "./LeaveStatusFilter.css";
import "./LeaveManagementUpgrade.css";

const API_URL = "http://localhost:4000/api/leaves";
const BALANCE_API_URL = "http://localhost:4000/api/leave-balances";
const HOLIDAY_API_URL = "http://localhost:4000/api/holidays";

type LeaveStatus = "pending" | "approved" | "rejected";
type LeaveType = "casual" | "sick" | "earned" | "other";

interface LeaveRecord {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  status: LeaveStatus;
  applied_at: string;
  reviewed_at: string | null;
  reviewer_comments: string | null;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  department: string | null;
}

interface LeaveBalance {
  id: string;
  employee_id: string;
  leave_year: number;
  leave_type: LeaveType;
  total_days: number;
  used_days: number;
  remaining_days: number;
}

interface BalanceResponse {
  success: boolean;
  balances: LeaveBalance[];
}

interface Holiday {
  id: string;
  holiday_date: string;
  holiday_name: string;
}

interface HolidayResponse {
  success: boolean;
  holidays: Holiday[];
}

interface LeaveManagementProps {
  employees: Employee[];
  user: LoggedInUser;
}

const initialForm = {
  employee_id: "",
  leave_type: "casual" as LeaveType,
  start_date: "",
  end_date: "",
  reason: "",
};

const leaveLabels: Record<LeaveType, string> = {
  casual: "Casual Leave",
  sick: "Sick Leave",
  earned: "Earned Leave",
  other: "Other Leave",
};

function LeaveManagement({ employees, user }: LeaveManagementProps) {
  const isAdmin = user.role === "admin";
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);
  const [dashboardBalances, setDashboardBalances] = useState<LeaveBalance[]>([]);
  const [activeLeaveTab, setActiveLeaveTab] = useState<"requests" | "balance">("requests");
  const [balanceEmployeeId, setBalanceEmployeeId] = useState(user.employeeId ?? "");
  const [balanceDashboardYear, setBalanceDashboardYear] = useState(new Date().getFullYear());
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  const [form, setForm] = useState(() => ({
    ...initialForm,
    employee_id: isAdmin ? "" : (user.employeeId ?? ""),
  }));
  const [filterEmployee, setFilterEmployee] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchLeaves = useCallback(async () => {
    setLoading(true);

    try {
      const response = await fetch(API_URL, { headers: authHeaders() });
      const data: {
        success?: boolean;
        leaves?: LeaveRecord[];
        message?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to load leave requests.");
      }

      setLeaves(data.leaves ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load leave requests."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchDashboardBalances = useCallback(async () => {
    if (!balanceEmployeeId) {
      setDashboardBalances([]);
      return;
    }
    try {
      const response = await fetch(
        `${BALANCE_API_URL}?year=${balanceDashboardYear}&employee_id=${balanceEmployeeId}`,
        { headers: authHeaders() }
      );
      const data: BalanceResponse = await response.json();
      if (!response.ok || !data.success) {
        throw new Error("Unable to load leave balance.");
      }
      setDashboardBalances(data.balances ?? []);
    } catch (err) {
      setDashboardBalances([]);
      setError(err instanceof Error ? err.message : "Unable to load leave balance.");
    }
  }, [balanceEmployeeId, balanceDashboardYear]);

  const fetchHolidays = useCallback(async () => {
    try {
      const response = await fetch(HOLIDAY_API_URL, { headers: authHeaders() });
      const data: HolidayResponse = await response.json();

      if (!response.ok || !data.success) {
        throw new Error("Unable to load company holidays.");
      }

      setHolidays(data.holidays ?? []);
    } catch {
      setHolidays([]);
    }
  }, []);

  useEffect(() => {
    void fetchLeaves();
    void fetchHolidays();
  }, [fetchLeaves, fetchHolidays]);

  useEffect(() => {
    void fetchDashboardBalances();
  }, [fetchDashboardBalances]);

  const holidayDates = useMemo(
    () => new Set(holidays.map((holiday) => holiday.holiday_date.slice(0, 10))),
    [holidays]
  );

  // Count eligible leave days, excluding Sundays and company holidays.
  function countLeaveDays(start: string, end: string): number {
    if (!start || !end || end < start) return 0;

    const startDate = new Date(`${start}T00:00:00Z`);
    const endDate = new Date(`${end}T00:00:00Z`);

    let count = 0;

    for (
      const current = new Date(startDate);
      current <= endDate;
      current.setUTCDate(current.getUTCDate() + 1)
    ) {
      const dateString = current.toISOString().slice(0, 10);
      const isSunday = current.getUTCDay() === 0;
      const isHoliday = holidayDates.has(dateString);

      if (!isSunday && !isHoliday) {
        count++;
      }
    }

    return count;
  }

  const requestedDays = useMemo(
    () => countLeaveDays(form.start_date, form.end_date),
    [form.start_date, form.end_date, holidayDates]
  );

  const stats = useMemo(() => ({
    total: leaves.length,
    pending: leaves.filter((leave) => leave.status === "pending").length,
    approved: leaves.filter((leave) => leave.status === "approved").length,
    rejected: leaves.filter((leave) => leave.status === "rejected").length,
  }), [leaves]);

  useEffect(() => {
    if (!statusMenuOpen) return;
    function dismiss(event: MouseEvent) {
      if (statusMenuRef.current && !statusMenuRef.current.contains(event.target as Node)) {
        setStatusMenuOpen(false);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setStatusMenuOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [statusMenuOpen]);

  const statusOptions = [
    { value: "all", label: "All Requests", count: stats.total },
    { value: "pending", label: "Pending", count: stats.pending },
    { value: "approved", label: "Approved", count: stats.approved },
    { value: "rejected", label: "Rejected", count: stats.rejected },
  ];

  const filteredLeaves = useMemo(
    () =>
      leaves.filter((leave) => {
        const matchesEmployee =
          filterEmployee === "all" ||
          leave.employee_id === filterEmployee;

        const matchesStatus =
          filterStatus === "all" || leave.status === filterStatus;

        return matchesEmployee && matchesStatus;
      }),
    [leaves, filterEmployee, filterStatus]
  );

  function updateForm(
    field: keyof typeof initialForm,
    value: string
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (isAdmin && !form.employee_id) {
      setError("Please select an employee.");
      return;
    }

    if (!isAdmin && !user.employeeId) {
      setError("Your employee account is not linked to an employee record.");
      return;
    }

    if (!form.start_date || !form.end_date) {
      setError("Please select both leave dates.");
      return;
    }

    if (form.end_date < form.start_date) {
      setError("End date cannot be earlier than start date.");
      return;
    }

    if (
      new Date(`${form.start_date}T00:00:00Z`).getUTCFullYear() !==
      new Date(`${form.end_date}T00:00:00Z`).getUTCFullYear()
    ) {
      setError("Please submit separate leave requests for different years.");
      return;
    }

    if (requestedDays === 0) {
      setError("The selected dates contain no eligible leave days.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          ...form,
          employee_id: isAdmin ? form.employee_id : user.employeeId,
        }),
      });

      const data: { message?: string } = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to submit leave request."
        );
      }

      setForm({
        ...initialForm,
        employee_id: isAdmin ? "" : (user.employeeId ?? ""),
      });
      setSuccess(data.message || "Leave request submitted successfully.");
      await fetchLeaves();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit leave request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function reviewLeave(
    id: string,
    status: "approved" | "rejected"
  ) {
    if (!isAdmin) return;

    setError("");
    setSuccess("");
    setReviewingId(id);

    try {
      const response = await fetch(`${API_URL}/${id}/review`, {
        method: "PATCH",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          status,
          reviewer_comments: reviewComments[id] ?? "",
        }),
      });

      const data: { message?: string } = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to review leave request."
        );
      }

      setSuccess(data.message || `Leave request ${status}.`);

      await fetchLeaves();

      if (status === "approved") {
        await fetchDashboardBalances();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to review leave request."
      );
    } finally {
      setReviewingId("");
    }
  }

  function displayDate(value: string) {
    if (!value) return "-";

    const [year, month, day] = value.slice(0, 10).split("-").map(Number);

    return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  return (
    <section className="leave-management-section wg-pto">
      <div className="leave-heading wg-pto-flat-header">
        <div className="wg-pto-flat-identity">
          <div className="wg-pto-flat-icon">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M16 3v4M8 3v4M3 10h18" />
              <path d="m9 15 2 2 4-4" />
            </svg>
          </div>
      
          <div className="wg-pto-flat-copy">
            <h2>Paid Time Off</h2>
      
            <p>
              {isAdmin
                ? "Review, approve, and track employee leave requests."
                : "Apply for leave and track your request status."}
            </p>
          </div>
        </div>
      
        <button
          type="button"
          className={`wg-pto-flat-refresh ${
            loading ? "is-refreshing" : ""
          }`}
          onClick={() => {
            void fetchLeaves();
            void fetchDashboardBalances();
            void fetchHolidays();
          }}
          disabled={loading}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 11a8 8 0 1 0-2 6" />
            <path d="M20 4v7h-7" />
          </svg>
      
          <span>
            {loading ? "Refreshing..." : "Refresh"}
          </span>
        </button>
      </div>
      <div className="leave-section-tabs" role="tablist" aria-label="Leave management sections">
        <button type="button" role="tab" aria-selected={activeLeaveTab === "requests"} className={activeLeaveTab === "requests" ? "active" : ""} onClick={() => setActiveLeaveTab("requests")}>Leave Requests</button>
        <button type="button" role="tab" aria-selected={activeLeaveTab === "balance"} className={activeLeaveTab === "balance" ? "active" : ""} onClick={() => setActiveLeaveTab("balance")}>Leave History</button>
      </div>

      {activeLeaveTab === "requests" && <>
      <div className="leave-stat-grid">
        <div className="leave-stat-card">
          <span>Total Requests</span>
          <strong>{stats.total}</strong>
        </div>
        <div className="leave-stat-card pending">
          <span>Pending</span>
          <strong>{stats.pending}</strong>
        </div>
        <div className="leave-stat-card approved">
          <span>Approved</span>
          <strong>{stats.approved}</strong>
        </div>
        <div className="leave-stat-card rejected">
          <span>Rejected</span>
          <strong>{stats.rejected}</strong>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}
      {success && <p className="success-message">{success}</p>}

      <div
        className={`leave-content-grid ${isAdmin ? "admin-leave-layout" : ""}`}
        style={isAdmin ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined}
      >
        {!isAdmin && (
        <form className="leave-form-card" onSubmit={submitLeave}>
          <h3>Apply for Leave</h3>

          {isAdmin ? (
            <>
              <label htmlFor="leave-employee">Employee</label>
              <select
                id="leave-employee"
                value={form.employee_id}
                onChange={(event) =>
                  updateForm("employee_id", event.target.value)
                }
                required
              >
                <option value="">Select employee</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.employee_code} - {employee.first_name}{" "}
                    {employee.last_name ?? ""}
                  </option>
                ))}
              </select>
            </>
          ) : (
              <p className="info-message">Applying as your employee account.</p>
            )
          }

          <label htmlFor="leave-type">Leave Type</label>
          <select
            id="leave-type"
            value={form.leave_type}
            onChange={(event) =>
              updateForm("leave_type", event.target.value)
            }
          >
            <option value="casual">Casual Leave</option>
            <option value="sick">Sick Leave</option>
            <option value="earned">Earned Leave</option>
            <option value="other">Other Leave</option>
          </select>

          <div className="leave-date-fields">
            <div>
              <label htmlFor="leave-start">Start Date</label>
              <input
                id="leave-start"
                type="date"
                value={form.start_date}
                onChange={(event) => {
                  updateForm("start_date", event.target.value);
                  if (
                    form.end_date &&
                    event.target.value &&
                    form.end_date.slice(0, 4) !== event.target.value.slice(0, 4)
                  ) {
                    updateForm("end_date", "");
                  }
                }}
                required
              />
            </div>

            <div>
              <label htmlFor="leave-end">End Date</label>
              <input
                id="leave-end"
                type="date"
                min={form.start_date || undefined}
                value={form.end_date}
                onChange={(event) =>
                  updateForm("end_date", event.target.value)
                }
                required
              />
            </div>
          </div>

          {form.start_date && form.end_date && form.end_date >= form.start_date && (
            <div className="requested-leave-days">
              <span>Eligible leave days requested</span>
              <strong>{requestedDays} days</strong>
              <small>Sundays and company holidays are excluded.</small>
            </div>
          )}

          <label htmlFor="leave-reason">Reason</label>
          <textarea
            id="leave-reason"
            rows={4}
            placeholder="Enter reason for leave..."
            value={form.reason}
            onChange={(event) =>
              updateForm("reason", event.target.value)
            }
            required
          />

          <button
            className="leave-submit-button"
            type="submit"
            disabled={
              submitting ||
              (isAdmin && employees.length === 0) ||
              !form.employee_id ||
              requestedDays === 0
            }
          >
            {submitting ? "Submitting..." : "Submit Leave Request"}
          </button>

          {isAdmin && employees.length === 0 && (
            <small>Add an employee before applying for leave.</small>
          )}
        </form>
        )}

        <div className="leave-requests-card">
          <div className="leave-list-heading">
            <div>
              <h3>{isAdmin ? "Leave Requests" : "My Leave Requests"}</h3>
              <p>
                {isAdmin
                  ? "Review and track submitted requests."
                  : "Track your submitted requests and their status."}
              </p>
            </div>
            <div className="wg-leave-status-filter" ref={statusMenuRef}>
              <button
                type="button"
                className={`wg-leave-filter-trigger ${statusMenuOpen ? "is-open" : ""}`}
                aria-label="Filter leave requests by status"
                aria-haspopup="true"
                aria-expanded={statusMenuOpen}
                onClick={() => setStatusMenuOpen((open) => !open)}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M7 12h10m-7 5h4" /></svg>
                <span>{statusOptions.find((option) => option.value === filterStatus)?.label ?? "All Requests"}</span>
                <svg className="wg-leave-filter-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {statusMenuOpen && (
                <div className="wg-leave-filter-menu" role="group" aria-label="Leave request statuses">
                  <div className="wg-leave-filter-menu-title">FILTER BY STATUS</div>
                  {statusOptions.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      className={`wg-leave-filter-option ${filterStatus === option.value ? "is-selected" : ""}`}
                      aria-pressed={filterStatus === option.value}
                      onClick={() => { setFilterStatus(option.value); setStatusMenuOpen(false); }}
                    >
                      <span className={`wg-leave-filter-dot wg-leave-filter-dot--${option.value}`} />
                      <span className="wg-leave-filter-option-label">{option.label}</span>
                      <span className="wg-leave-filter-count">{option.count}</span>
                      {filterStatus === option.value && <span className="wg-leave-filter-check" aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {isAdmin && <div className="leave-filters">
              <select
                aria-label="Filter by employee"
                value={filterEmployee}
                onChange={(event) => setFilterEmployee(event.target.value)}
              >
                <option value="all">All Employees</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.employee_code} - {employee.first_name}
                  </option>
                ))}
              </select>
          </div>}

          {loading ? (
            <p className="info-message">Loading leave requests...</p>
          ) : filteredLeaves.length === 0 ? (
            <div className="leave-empty-state">
              <h4>No leave requests found</h4>
              <p>
                {isAdmin
                  ? "Employee leave requests will appear here when submitted."
                  : "Your submitted requests will appear here."}
              </p>
            </div>
          ) : (
            <div className="leave-request-list">
              {filteredLeaves.map((leave) => (
                <article className={`leave-request-item wg-pto-${leave.status}`} key={leave.id}>
                  <div className="leave-request-topline">
                    <div>
                      <strong>
                        {leave.first_name} {leave.last_name ?? ""}
                      </strong>
                      <small>
                        {leave.employee_code}
                        {leave.department ? ` · ${leave.department}` : ""}
                      </small>
                    </div>

                    <span className={`leave-status-badge ${leave.status}`}>
                      {leave.status}
                    </span>
                  </div>

                  <div className="leave-request-details">
                    <span>
                      <b>Type:</b> {leaveLabels[leave.leave_type]}
                    </span>
                    <span>
                      <b>From:</b> {displayDate(leave.start_date)}
                    </span>
                    <span>
                      <b>To:</b> {displayDate(leave.end_date)}
                    </span>
                  </div>

                  <p className="leave-reason-text">
                    <b>Reason:</b> {leave.reason}
                  </p>

                  {leave.reviewer_comments && (
                    <p className="leave-review-text">
                      <b>Review comments:</b> {leave.reviewer_comments}
                    </p>
                  )}

                  {isAdmin && leave.status === "pending" && (
                    <div className="leave-review-controls">
                      <input
                        type="text"
                        placeholder="Optional reviewer comment"
                        value={reviewComments[leave.id] ?? ""}
                        onChange={(event) =>
                          setReviewComments((previous) => ({
                            ...previous,
                            [leave.id]: event.target.value,
                          }))
                        }
                      />

                      <div>
                        <button
                          type="button"
                          className="leave-approve-button"
                          disabled={reviewingId === leave.id}
                          onClick={() =>
                            void reviewLeave(leave.id, "approved")
                          }
                        >
                          {reviewingId === leave.id ? "Saving..." : "Approve"}
                        </button>

                        <button
                          type="button"
                          className="leave-reject-button"
                          disabled={reviewingId === leave.id}
                          onClick={() =>
                            void reviewLeave(leave.id, "rejected")
                          }
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
      </>}

      {activeLeaveTab === "balance" && (
        <section className="leave-requests-card leave-balance-panel">
          <div className="leave-list-heading">
            <div><h3>Leave History</h3><p>View allocated, used and remaining leave days.</p></div>
          </div>
          <div className="leave-filters">
            {isAdmin && (
              <select aria-label="Select employee for leave balance" value={balanceEmployeeId} onChange={(event) => setBalanceEmployeeId(event.target.value)}>
                <option value="">Select employee</option>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.employee_code} - {employee.first_name} {employee.last_name ?? ""}</option>)}
              </select>
            )}
            <select aria-label="Leave year" value={balanceDashboardYear} onChange={(event) => setBalanceDashboardYear(Number(event.target.value))}>
              {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
            <button type="button" className="leave-refresh-button" onClick={() => void fetchDashboardBalances()}>↻ Refresh</button>
          </div>
          {!balanceEmployeeId ? (
            <p className="info-message">Select an employee to view leave balance.</p>
          ) : dashboardBalances.length === 0 ? (
            <p className="info-message">No leave balance records found for this employee and year.</p>
          ) : (
            <div className="leave-balance-table-wrap">
              <table className="leave-balance-table">
                <thead><tr><th>Leave Type</th><th>Allocated</th><th>Used</th><th>Remaining</th></tr></thead>
                <tbody>{dashboardBalances.map((balance) => (
                  <tr key={balance.id}>
                    <td>{leaveLabels[balance.leave_type]}</td>
                    <td>{Number(balance.total_days)}</td>
                    <td>{Number(balance.used_days)}</td>
                    <td><strong>{Number(balance.remaining_days)}</strong></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  );
}

export default LeaveManagement;
