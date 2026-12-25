import { useReadIndex } from "../utils/readUnread";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Employee } from "../types/employee";
import type { LoggedInUser } from "./Login";
import { authHeaders } from "../utils/auth";
import "./LeaveStatusFilter.css";
import "./LeaveManagementUpgrade.css";

const API_URL = "/api/leaves";
const BALANCE_API_URL = "/api/leave-balances";
const HOLIDAY_API_URL = "/api/holidays";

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
  onClose?: () => void;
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

function LeaveManagement({ employees, user, onClose }: LeaveManagementProps) {
  const isAdmin = user.role === "admin";
  const [applyOpen, setApplyOpen] = useState(false);
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);
  const reads=useReadIndex("leave",leaves);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState("");
  const [dashboardBalances, setDashboardBalances] = useState<LeaveBalance[]>([]);
  const [activeLeaveTab, setActiveLeaveTab] = useState<"requests" | "balance">("requests");
  const [balanceEmployeeId, setBalanceEmployeeId] = useState(user.employeeId ?? "");
  const [balanceDashboardYear, setBalanceDashboardYear] = useState(new Date().getFullYear());
  const [mode, setMode] = useState<"single" | "multiple">("single");
  const [dates,setDates] = useState<string[]>([]);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [holidayReady, setHolidayReady] = useState(false);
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

  const balanceRequest = useRef(0);
  const fetchDashboardBalances = useCallback(async () => {
    const request = ++balanceRequest.current;
    setBalanceError("");
    setDashboardBalances([]);
    setBalanceLoading(Boolean(balanceEmployeeId));
    if (!balanceEmployeeId) return;
    try {
      const response = await fetch(`${BALANCE_API_URL}?year=${balanceDashboardYear}&employee_id=${balanceEmployeeId}`, { headers: authHeaders() });
      const data: BalanceResponse = await response.json();
      if (!response.ok || !data.success) throw new Error("Unable to load leave balance.");
      if (request === balanceRequest.current) setDashboardBalances(data.balances ?? []);
    } catch (err) {
      if (request === balanceRequest.current) setBalanceError(err instanceof Error ? err.message : "Unable to load leave balance.");
    } finally {
      if (request === balanceRequest.current) setBalanceLoading(false);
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
      setHolidayReady(true);
    } catch {
      setHolidays([]);
      setHolidayReady(false);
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
    () => mode === "multiple" ? dates.length : countLeaveDays(form.start_date, form.end_date),
    [form.start_date, form.end_date, holidayDates, mode, dates]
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

    if (mode === "multiple" ? !dates.length : (!form.start_date || !form.end_date)) {
      setError("Please select both leave dates.");
      return;
    }

    if (mode !== "multiple" && form.end_date < form.start_date) {
      setError("End date cannot be earlier than start date.");
      return;
    }

    if (
      mode !== "multiple" && new Date(`${form.start_date}T00:00:00Z`).getUTCFullYear() !==
      new Date(`${form.end_date}T00:00:00Z`).getUTCFullYear()
    ) {
      setError("Please submit separate leave requests for different years.");
      return;
    }

    if (!holidayReady) { setError("Holiday calendar unavailable. Please refresh."); return; }
    if (mode !== "multiple" && leaves.some(l=>l.employee_id===form.employee_id&&l.status!=="rejected"&&l.start_date<=form.end_date&&l.end_date>=form.start_date&&countLeaveDays(l.start_date>form.start_date?l.start_date:form.start_date,l.end_date<form.end_date?l.end_date:form.end_date)>0)) {setError("Selected dates overlap an existing leave request.");return;}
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
          ...(mode === "multiple" ? {start_date:dates[0],end_date:dates[dates.length-1],selected_dates:dates} : {}),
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
      setDates([]);
      setApplyOpen(false);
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
    <section className="leave-management-section wg-pto wg-pto-premium">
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
            <h2>PTO / Leave</h2>
      
            <p>
              {isAdmin
                ? "Review, approve, and track employee leave requests."
                : "Apply for leave and track your request status."}
            </p>
          </div>
        </div>
      
        <div className="pto-header-actions">
        {!isAdmin && <button type="button" className="pto-apply-top" aria-expanded={applyOpen} onClick={()=>{setActiveLeaveTab("requests");setApplyOpen(v=>!v);}}>{applyOpen ? "Cancel application" : "+ Apply for Leave"}</button>}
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
        {onClose && <button type="button" className="pto-close" aria-label="Close PTO" onClick={onClose}>×</button>}
        </div>
      </div>
      <div className="leave-section-tabs" role="tablist" aria-label="Leave management sections">
        <button type="button" role="tab" aria-selected={activeLeaveTab === "requests"} className={activeLeaveTab === "requests" ? "active" : ""} onClick={() => setActiveLeaveTab("requests")}>Leave Requests</button>
        <button type="button" role="tab" aria-selected={activeLeaveTab === "balance"} className={activeLeaveTab === "balance" ? "active" : ""} onClick={() => setActiveLeaveTab("balance")}>Leave History</button>
      </div>

      {activeLeaveTab === "requests" && <>
      <div className="leave-stat-grid">
        <div className="leave-stat-card">
          <span>{isAdmin ? "Total Requests" : "My Leave Balance"}</span>
          <strong>{isAdmin ? stats.total : balanceLoading || balanceError || !dashboardBalances.length ? "—" : `${dashboardBalances.reduce((n,b)=>n+Number(b.remaining_days),0)} days`}</strong>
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
        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        {!isAdmin && applyOpen && (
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

          <div className="pto-mode" role="group" aria-label="Leave duration">
            <button type="button" aria-pressed={mode === "single"} onClick={() => {setMode("single");setDates([]);setForm(f=>({...f,start_date:"",end_date:""}));}}>One day</button>
            <button type="button" aria-pressed={mode === "multiple"} onClick={()=>{setMode("multiple");setDates([]);setForm(f=>({...f,start_date:"",end_date:""}));}}>Multiple dates</button>
          </div>
          <div className="pto-calendar">
            <div className="pto-month"><button type="button" aria-label="Previous month" onClick={()=>setMonth(m=>new Date(m.getFullYear(),m.getMonth()-1,1))}>‹</button><strong>{month.toLocaleDateString("en-IN",{month:"long",year:"numeric"})}</strong><button type="button" aria-label="Next month" onClick={()=>setMonth(m=>new Date(m.getFullYear(),m.getMonth()+1,1))}>›</button></div>
            <div className="pto-days">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=><small key={d}>{d}</small>)}
            {Array.from({length:(month.getDay()+6)%7},(_,i)=><span key={`blank-${i}`}/>)}
            {Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{
              const d=new Date(month.getFullYear(),month.getMonth(),i+1);const iso=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(i+1).padStart(2,"0")}`;
              const holiday=holidays.find(h=>h.holiday_date.slice(0,10)===iso);const off=d.getDay()===0||holidayDates.has(iso);const edge=mode==="multiple"?dates.includes(iso):iso===form.start_date||iso===form.end_date;
              const reserved=leaves.some(l=>l.employee_id===form.employee_id&&l.status!=="rejected"&&iso>=l.start_date&&iso<=l.end_date);
              return <button type="button" key={iso} disabled={off||reserved||!holidayReady} title={holiday?.holiday_name||(off?"Sunday":reserved?"Existing leave":iso)} aria-label={`${iso}${holiday?` ${holiday.holiday_name}`:off?" Sunday":reserved?" Existing leave":""}`} aria-pressed={edge} className={`${off?"off":""} ${reserved?"reserved":""} ${edge?"edge":""}`} onClick={()=>{if(mode==="multiple"){if(dates.length&&dates[0].slice(0,4)!==iso.slice(0,4)){setError("Select dates within one leave year.");return;}setError("");setDates(old=>old.includes(iso)?old.filter(x=>x!==iso):[...old,iso].sort());return;}setError("");setForm(f=>({...f,start_date:iso,end_date:iso}));}}>{i+1}</button>;
            })}</div>
            <div className="pto-legend"><span>● Selected</span><span>● Holiday / Sunday</span><span>● Existing leave</span></div>
          </div>
          {!holidayReady&&<p role="alert">Holiday calendar unavailable. Refresh before applying.</p>}
          <div className="pto-selection"><strong>{mode==="multiple"?`${dates.length} dates selected`:form.start_date?displayDate(form.start_date):"Select a date"}</strong><button type="button" onClick={()=>{setDates([]);setForm(f=>({...f,start_date:"",end_date:""}));}}>Clear</button></div>
          {mode==="multiple"&&<div className="pto-date-chips">{dates.map(d=><button type="button" key={d} onClick={()=>setDates(old=>old.filter(x=>x!==d))}>{displayDate(d)} ×</button>)}</div>}
          <div className="requested-leave-days"><span>Actual leave deduction</span><strong>{requestedDays} {requestedDays===1?"day":"days"}</strong><small>{form.start_date&&form.end_date?Math.round((Date.parse(form.end_date)-Date.parse(form.start_date))/86400000)+1-requestedDays:0} non-working days excluded</small></div>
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
              !holidayReady || !form.reason.trim() || requestedDays === 0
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
            <div className="leave-request-list"><div className="pto-request-row pto-table-head"><span>Leave type{isAdmin ? " / Employee" : ""}</span><span>Dates</span><span>Duration</span><span>Status</span></div>
              {filteredLeaves.map((leave) => (
                <article className={`leave-request-item wg-pto-${leave.status}`} key={leave.id} {...reads.passive(leave)}>
                  <div className="pto-request-row">
                    <div><strong>{leaveLabels[leave.leave_type]}</strong>{isAdmin && <small>{leave.first_name} {leave.last_name ?? ""} · {leave.employee_code}</small>}</div>
                    <span>{displayDate(leave.start_date)}{leave.start_date !== leave.end_date ? ` – ${displayDate(leave.end_date)}` : ""}</span>
                    <span>{holidayReady ? `${countLeaveDays(leave.start_date,leave.end_date)} day(s)` : "—"}</span>
                    <span className={`leave-status-badge ${leave.status}`}>{leave.status}</span>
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

      {activeLeaveTab === "balance" && (() => {
        const ready = !!balanceEmployeeId && !balanceLoading && !balanceError && dashboardBalances.length > 0;
        const totals = dashboardBalances.reduce((a, r) => ({ allocated: a.allocated + Number(r.total_days), used: a.used + Number(r.used_days), remaining: a.remaining + Number(r.remaining_days) }), { allocated: 0, used: 0, remaining: 0 });
        const history = leaves.filter(r => r.employee_id === balanceEmployeeId && r.start_date.slice(0, 4) <= String(balanceDashboardYear) && r.end_date.slice(0, 4) >= String(balanceDashboardYear));
        return <section className="lh-simple">
          <header className="lh-head"><div><h3>Leave History</h3><p>Annual leave balance and requests</p></div><div className="lh-controls">
            {isAdmin && <select aria-label="Employee" value={balanceEmployeeId} onChange={e => setBalanceEmployeeId(e.target.value)}><option value="">Select employee</option>{employees.map(e => <option key={e.id} value={e.id}>{e.employee_code} · {e.first_name}</option>)}</select>}
            <select aria-label="Leave year" value={balanceDashboardYear} onChange={e => setBalanceDashboardYear(Number(e.target.value))}>{Array.from({length:101},(_,i)=>2000+i).reverse().map(y=><option key={y} value={y}>{y}</option>)}</select>
          </div></header>
          <div className="lh-totals">{([['Allocated',totals.allocated],['Used',totals.used],['Remaining',totals.remaining]] as const).map(([label,value])=><div key={label}><span>{label}</span><strong>{ready?value:'—'} <small>days</small></strong></div>)}</div>
          {!balanceEmployeeId ? <p className="lh-note">Select an employee.</p> : balanceLoading ? <p className="lh-note" role="status">Loading leave balance…</p> : balanceError ? <p className="lh-note" role="alert">{balanceError} <button type="button" onClick={()=>void fetchDashboardBalances()}>Retry</button></p> : !ready ? <p className="lh-note">Leave allowance not configured for {balanceDashboardYear}.</p> : <div className="leave-balance-table-wrap"><table className="leave-balance-table"><thead><tr><th>Leave type</th><th>Allocated</th><th>Used</th><th>Remaining</th></tr></thead><tbody>{dashboardBalances.map(r=><tr key={r.id}><td>{leaveLabels[r.leave_type]}</td><td>{Number(r.total_days)}</td><td>{Number(r.used_days)}</td><td><strong>{Number(r.remaining_days)}</strong></td></tr>)}</tbody></table></div>}
          <div className="lh-history"><h4>Requests</h4>{!balanceEmployeeId ? <p>Select an employee.</p> : loading ? <p>Loading requests…</p> : error ? <p role="alert">{error}</p> : !history.length ? <p>No requests for this year.</p> : <div className="leave-balance-table-wrap"><table className="leave-balance-table"><thead><tr><th>Leave type</th><th>Date</th><th>Status</th></tr></thead><tbody>{history.map(r=><tr key={r.id} {...reads.passive(r)}><td>{leaveLabels[r.leave_type]}</td><td>{displayDate(r.start_date)}{r.start_date!==r.end_date?' – '+displayDate(r.end_date):''}</td><td><span className={'leave-status-badge '+r.status}>{r.status}</span></td></tr>)}</tbody></table></div>}</div>
        </section>;
      })()}
    </section>
  );
}

export default LeaveManagement;
