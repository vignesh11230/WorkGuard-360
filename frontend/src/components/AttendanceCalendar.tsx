import { useReadIndex } from "../utils/readUnread";
import type { LoggedInUser } from "./Login";
import LeaveManagement from "./LeaveManagement";
import "./AttendanceCommand.css";
import "./AttendanceHeaderFinal.css";
import AttendanceTimePicker from "./AttendanceTimePicker";

import "./AttendanceCalendarUpgrade.css";
import "./AttendanceRegularizationUpgrade.css";
import AttendanceIntelligence from "./AttendanceIntelligence";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Employee } from "../types/employee";
import { authHeaders } from "../utils/auth";
import * as XLSX from "xlsx";


import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import companyLogo from "../assets/new-line-printers.png";
const API_URL = "/api/attendance";

type AttendanceStatus = "present" | "absent" | "leave" | "half_day";

interface AttendanceRecord {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in: string | null;
  check_out: string | null;
  status: AttendanceStatus;
  notes: string | null;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  department: string | null;
}
interface CompanyHoliday {
  id: string;
  holiday_date: string;
  holiday_name: string;
}
interface AttendanceDraft {
  status: AttendanceStatus | "";
  check_in: string;
  check_out: string;
  notes: string;
}

type BreakType = "first_interval" | "lunch" | "second_interval";

interface AttendanceBreak {
  id: string;
  employee_id: string;
  attendance_id: string;
  attendance_date: string;
  break_type: BreakType;
  break_start: string | null;
  break_end: string | null;
  employee_code?: string;
  first_name?: string;
  last_name?: string | null;
}

interface RegularizationRequest {
  id: string; employee_id: string; attendance_date: string; reason: string;
  status: 'pending' | 'approved' | 'rejected'; review_comment: string | null;
  first_name: string; last_name: string | null; employee_code: string;
}

const BREAK_OPTIONS: Array<{
  type: BreakType;
  label: string;
  time: string;
}> = [
  { type: "first_interval", label: "First interval", time: "11:45 AM – 12:00 PM" },
  { type: "lunch", label: "Lunch", time: "2:00 PM – 3:00 PM" },
  { type: "second_interval", label: "Second interval", time: "4:45 PM – 5:00 PM" },
];

function formatBreakTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatWorkedDuration(
  checkIn: string | null,
  checkOut: string | null,
  breaks: AttendanceBreak[] = []
): string {
  if (!checkIn) return "Not checked in";
  if (!checkOut) return "In progress";

  const start = new Date(checkIn).getTime();
  const end = new Date(checkOut).getTime();

  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return "Unavailable";
  }

  const elapsedMinutes = Math.floor((end - start) / 60000);
  const breakMinutes = breaks.reduce((total, item) => {
    if (!item.break_start || !item.break_end) return total;
    const breakStart = new Date(item.break_start).getTime();
    const breakEnd = new Date(item.break_end).getTime();
    if (
      !Number.isFinite(breakStart) ||
      !Number.isFinite(breakEnd) ||
      breakEnd < breakStart
    ) {
      return total;
    }
    return total + Math.floor((breakEnd - breakStart) / 60000);
  }, 0);

  const workedMinutes = Math.max(0, elapsedMinutes - breakMinutes);
  const hours = Math.floor(workedMinutes / 60);
  const minutes = workedMinutes % 60;

  return `${hours} hr ${minutes} min`;
}

interface AttendanceCalendarProps {
  employees: Employee[];
  user: LoggedInUser;
  regularizationTarget?: {version:number; message:string} | null;
  onRegularizationTargetHandled?: () => void;
}

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  leave: "Leave",
  half_day: "Half Day",
};


// Daily exports use the same saved attendance and completed-break rules as the calendar.
type DailyEmployee = Pick<Employee, "id" | "employee_code" | "first_name" | "last_name">;
type DailyReportStatus = AttendanceStatus | "not_recorded";

interface DailyReportRow {
  code: string;
  name: string;
  status: DailyReportStatus;
  checkIn: string;
  checkOut: string;
  grossMinutes: number | null;
  breakMinutes: number | null;
  netMinutes: number | null;
  timingNote: string;
  notes: string;
}

function dailyTime(value: string | null): string {
  if (!value) return "-";
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return "-";
  return time.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function dailyDuration(minutes: number | null): string {
  return minutes === null
    ? "-"
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function buildDailyReport(
  date: string,
  roster: DailyEmployee[],
  attendance: AttendanceRecord[],
  breaks: AttendanceBreak[]
) {
  const rows: DailyReportRow[] = roster.map((employee) => {
    const record = attendance.find(
      (item) => item.employee_id === employee.id &&
        String(item.attendance_date).slice(0, 10) === date
    );
    const base = {
      code: employee.employee_code,
      name: `${employee.first_name} ${employee.last_name ?? ""}`.trim(),
      notes: record?.notes ?? "",
    };
    if (!record) {
      return {
        ...base, status: "not_recorded" as const, checkIn: "-", checkOut: "-",
        grossMinutes: null, breakMinutes: null, netMinutes: null,
        timingNote: "Attendance not recorded",
      };
    }

    const checkIn = dailyTime(record.check_in);
    const checkOut = dailyTime(record.check_out);
    if (record.status === "absent" || record.status === "leave") {
      return {
        ...base, status: record.status, checkIn, checkOut,
        grossMinutes: null, breakMinutes: null, netMinutes: null, timingNote: "",
      };
    }

    const employeeBreaks = breaks.filter(
      (item) => item.employee_id === employee.id &&
        item.attendance_id === record.id &&
        String(item.attendance_date).slice(0, 10) === date
    );
    let breakMinutes = 0;
    let incompleteBreak = false;
    for (const item of employeeBreaks) {
      if (!item.break_start || !item.break_end) {
        incompleteBreak = true;
        continue;
      }
      const start = new Date(item.break_start).getTime();
      const end = new Date(item.break_end).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
        incompleteBreak = true;
        continue;
      }
      breakMinutes += Math.floor((end - start) / 60000);
    }

    const start = record.check_in ? new Date(record.check_in).getTime() : NaN;
    const end = record.check_out ? new Date(record.check_out).getTime() : NaN;
    const grossMinutes = Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? Math.floor((end - start) / 60000)
      : null;
    const netMinutes = grossMinutes === null || incompleteBreak || breakMinutes > grossMinutes
      ? null
      : grossMinutes - breakMinutes;
    const notes: string[] = [];
    if (!record.check_in) notes.push("Check-in not recorded");
    else if (!record.check_out) notes.push("Check-out not recorded");
    else if (grossMinutes === null) notes.push("Invalid working times");
    if (incompleteBreak) notes.push("Incomplete or invalid break");
    if (grossMinutes !== null && breakMinutes > grossMinutes) {
      notes.push("Break time exceeds total time");
    }
    return {
      ...base,
      status: record.status,
      checkIn,
      checkOut,
      grossMinutes,
      breakMinutes,
      netMinutes,
      timingNote: notes.join("; "),
    };
  });
  const counts: Record<DailyReportStatus, number> = {
    present: 0, absent: 0, leave: 0, half_day: 0, not_recorded: 0,
  };
  rows.forEach((row) => { counts[row.status]++; });
  return { rows, counts };
}

function dailyStatusLabel(status: DailyReportStatus): string {
  return status === "not_recorded" ? "Not recorded" : STATUS_LABELS[status];
}

function dailyRemarks(row: DailyReportRow): string {
  return [row.notes, row.timingNote].filter(Boolean).join(" | ") || "-";
}


function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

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

function AttendanceCalendar({ employees, user, regularizationTarget, onRegularizationTargetHandled }: AttendanceCalendarProps) {
  const isAdmin = user.role === "admin";
  const [ptoOpen, setPtoOpen] = useState(false);
  useEffect(() => { if (!ptoOpen) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPtoOpen(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [ptoOpen]);
  const [view, setView] = useState<"all" | "individual">("all");
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [regularizations, setRegularizations] = useState<RegularizationRequest[]>([]);
  const regularizationReads=useReadIndex("regularization",regularizations);
  const [regularizationReason, setRegularizationReason] = useState('');
  const [regularizationModal, setRegularizationModal] = useState<'form' | 'info' | 'admin' | null>(null);
  const [regularizationInfo, setRegularizationInfo] = useState('');
  const [regularizationBusy, setRegularizationBusy] = useState(false);
  const [regularizationError, setRegularizationError] = useState('');
  const [regularizationSuccess, setRegularizationSuccess] = useState('');
  const regularizationBusyRef = useRef(false);
  regularizationBusyRef.current = regularizationBusy;
  const regularizationDialogRef = useRef<HTMLDivElement>(null);
  const regularizationTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!regularizationModal) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = regularizationDialogRef.current;
    (dialog?.querySelector<HTMLElement>('textarea, button'))?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !regularizationBusyRef.current) {
        setRegularizationModal(null);
        setRegularizationError('');
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      (regularizationTriggerRef.current ?? previousFocus)?.focus();
    };
  }, [regularizationModal]);

  const [monthDate, setMonthDate] = useState(() => new Date());

  const [selectedDate, setSelectedDate] = useState(
    localDateString(new Date())
  );

  useEffect(() => {
    if (!regularizationTarget) return;
    setRegularizationError("");
    if (isAdmin) {
      setRegularizationModal("admin");
    } else {
      const date = regularizationTarget.message.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
      if (date && !Number.isNaN(Date.parse(date))) {
        setSelectedDate(date);
        setMonthDate(new Date(date + "T12:00:00"));
      }
      setRegularizationInfo(regularizationTarget.message);
      setRegularizationModal("info");
    }
    onRegularizationTargetHandled?.();
  }, [regularizationTarget, isAdmin, onRegularizationTargetHandled]);

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const attendanceReads=useReadIndex("attendance",records);
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>({});
  const [breakRecords, setBreakRecords] = useState<AttendanceBreak[]>([]);
  const breakReads=useReadIndex("attendance-break",breakRecords);
  const [breakLoading, setBreakLoading] = useState(false);
  const [breakActionLoading, setBreakActionLoading] = useState("");

  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [selfAttendanceLoading, setSelfAttendanceLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dailyExportBusy, setDailyExportBusy] = useState<"excel" | "pdf" | "">("");
  const [dailyExportError, setDailyExportError] = useState("");
  const dailyExportLock = useRef(false);

  const effectiveView = isAdmin ? view : "individual";
  const effectiveSelectedEmployee = isAdmin
    ? selectedEmployee
    : user.employeeId ?? "";

  const year = monthDate.getFullYear();
  const monthIndex = monthDate.getMonth();

  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

  const monthTitle = monthDate.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  // Load attendance for the selected month.
  useEffect(() => {
    let cancelled = false;

    async function loadMonth() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `${API_URL}?month=${encodeURIComponent(monthKey)}`,
          { headers: authHeaders() }
        );

        const data: {
          success?: boolean;
          attendance?: AttendanceRecord[];
          message?: string;
        } = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load attendance.");
        }

        if (!cancelled) {
          setRecords(data.attendance ?? []);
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

    void loadMonth();

    return () => {
      cancelled = true;
    };
  }, [monthKey]);
  // Load optional break records for the selected date.
  useEffect(() => {
    let cancelled = false;

    async function loadBreaks() {
      setBreakLoading(true);
      try {
        const response = await fetch(
          `${API_URL}/breaks?date=${encodeURIComponent(selectedDate)}`,
          { headers: authHeaders() }
        );
        const data: { success?: boolean; breaks?: AttendanceBreak[]; message?: string } =
          await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load break records.");
        }

        if (!cancelled) {
          setBreakRecords(data.breaks ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setBreakRecords([]);
          setError(err instanceof Error ? err.message : "Unable to load break records.");
        }
      } finally {
        if (!cancelled) setBreakLoading(false);
      }
    }

    void loadBreaks();
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  // Load company holidays.
useEffect(() => {
  let cancelled = false;

  async function loadHolidays() {
    try {
      const response = await fetch(" /api/holidays", {
        headers: authHeaders(),
      });
      const data: {
        success?: boolean;
        holidays?: CompanyHoliday[];
        message?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to load company holidays.");
      }

      if (!cancelled) {
        setHolidays(data.holidays ?? []);
      }
    } catch (err) {
      console.error("Holiday loading error:", err);
    }
  }

  void loadHolidays();

  return () => {
    cancelled = true;
  };
}, []);

  // Build calendar days.
  async function refreshRegularizations() {
    try {
      const response = await fetch(`${API_URL}/regularizations`, {headers: authHeaders()});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not load requests');
      setRegularizations(data.requests ?? []);
    } catch (err) {setRegularizationError(err instanceof Error ? err.message : 'Unable to load requests');}
  }
  useEffect(() => {void refreshRegularizations();}, []);
  useEffect(() => {
    if (isAdmin) return;
    let active = true;
    let running = false;
    async function syncApproval() {
      if (running || regularizationBusyRef.current) return;
      running = true;
      try {
        const [requests, attendance] = await Promise.all([
          fetch(`${API_URL}/regularizations`, {headers: authHeaders()}),
          fetch(`${API_URL}?month=${encodeURIComponent(monthKey)}`, {headers: authHeaders()})
        ]);
        if (!requests.ok || !attendance.ok) return;
        const [r, a] = await Promise.all([requests.json(), attendance.json()]);
        if (active && !regularizationBusyRef.current) {
          setRegularizations(r.requests ?? []);
          setRecords(a.attendance ?? []);
        }
      } catch { /* Keep last successful data on temporary network failure. */ }
      finally { running = false; }
    }
    const timer = window.setInterval(() => void syncApproval(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isAdmin, monthKey]);

  async function submitRegularization() {
    setRegularizationBusy(true); setRegularizationError(''); setRegularizationSuccess('');
    try {
      const response = await fetch(`${API_URL}/regularizations`, {
        method:'POST', headers:authHeaders({'Content-Type':'application/json'}),
        body:JSON.stringify({attendance_date:selectedDate,reason:regularizationReason})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Submission failed');
      setRegularizationReason(''); setRegularizationModal(null); setRegularizationSuccess(data.message);
      await refreshRegularizations();
    } catch (err) {setRegularizationError(err instanceof Error ? err.message : 'Submission failed');}
    finally {setRegularizationBusy(false);}
  }

  async function reviewRegularization(id:string,status:'approved'|'rejected') {
    const comment = window.prompt(`Review comment for ${status} (optional):`);
    if (comment === null) return;
    setRegularizationBusy(true);setRegularizationError('');setRegularizationSuccess('');
    try {
      const response = await fetch(`${API_URL}/regularizations/${id}`, {
        method:'PATCH',headers:authHeaders({'Content-Type':'application/json'}),
        body:JSON.stringify({status,review_comment:comment})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Review failed');
      setRegularizationSuccess(data.message);
      await refreshRegularizations();
      const refreshed = await fetch(`${API_URL}?month=${monthKey}`,{headers:authHeaders()});
      if (refreshed.ok) {const result = await refreshed.json();setRecords(result.attendance ?? []);}
    } catch (err) {setRegularizationError(err instanceof Error ? err.message : 'Review failed');}
    finally {setRegularizationBusy(false);}
  }

  const todayIndia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const dayDifference = Math.round((Date.parse(`${todayIndia}T00:00:00Z`) - Date.parse(`${selectedDate}T00:00:00Z`)) / 86400000);
  const regularizationWithinWindow = dayDifference >= 1 && dayDifference <= 10;
  const selectedDayRecord = records.find(record =>
    String(record.attendance_date).slice(0, 10) === selectedDate &&
    record.employee_id === effectiveSelectedEmployee
  );
  const selectedDayAbsent = selectedDayRecord?.status === 'absent';
  const selectedDayRequest = regularizations.find(item => String(item.attendance_date).slice(0, 10) === selectedDate);
  const canApplyRegularization = !isAdmin && selectedDayAbsent && regularizationWithinWindow && !selectedDayRequest;

  function openRegularizationForDate(date: string) {
    if (isAdmin) return;
    const record = records.find(item => String(item.attendance_date).slice(0, 10) === date && item.employee_id === user.employeeId);
    if (record?.status !== 'absent') return;
    const request = regularizations.find(item => String(item.attendance_date).slice(0, 10) === date);
    const difference = Math.round((Date.parse(`${todayIndia}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);
    setRegularizationError('');
    setRegularizationReason('');
    if (request) {
      setRegularizationInfo(`Your regularization request for ${date} is ${request.status}.`);
      setRegularizationModal('info');
    } else if (difference === 0) {
      setRegularizationInfo('You can apply for regularization starting tomorrow.');
      setRegularizationModal('info');
    } else if (difference < 1 || difference > 10) {
      setRegularizationInfo('Regularization is allowed only within 10 calendar days after the absent date.');
      setRegularizationModal('info');
    } else {
      setRegularizationModal('form');
    }
  }

  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, monthIndex, 1).getDay();
    const numberOfDays = new Date(year, monthIndex + 1, 0).getDate();

    const cells: Array<number | null> = [];

    for (let i = 0; i < firstDay; i++) {
      cells.push(null);
    }

    for (let day = 1; day <= numberOfDays; day++) {
      cells.push(day);
    }

    return cells;
  }, [year, monthIndex]);

  // Group attendance records by date.
  const recordsByDate = useMemo(() => {
    const grouped: Record<string, AttendanceRecord[]> = {};

    records.forEach((record) => {
      const date = String(record.attendance_date).slice(0, 10);

      if (!grouped[date]) {
        grouped[date] = [];
      }

      grouped[date].push(record);
    });

    return grouped;
  }, [records]);

  // Monthly attendance statistics.
  const monthlyStats = useMemo(() => {
    const visibleRecords =
      effectiveView === "all"
        ? records
        : records.filter(
            (record) => record.employee_id === effectiveSelectedEmployee
          );

    return {
      present: visibleRecords.filter(
        (record) => record.status === "present"
      ).length,

      absent: visibleRecords.filter(
        (record) => record.status === "absent"
      ).length,

      leave: visibleRecords.filter(
        (record) => record.status === "leave"
      ).length,

      half_day: visibleRecords.filter(
        (record) => record.status === "half_day"
      ).length,
    };
  }, [records, view, selectedEmployee]);

  // Employee-wise monthly attendance report.
  const employeeMonthlyReports = useMemo(() => {
    return employees.map((employee) => {
      const employeeRecords = records.filter(
        (record) => record.employee_id === employee.id
      );

      const present = employeeRecords.filter(
        (record) => record.status === "present"
      ).length;

      const absent = employeeRecords.filter(
        (record) => record.status === "absent"
      ).length;

      const leave = employeeRecords.filter(
        (record) => record.status === "leave"
      ).length;

      const halfDay = employeeRecords.filter(
        (record) => record.status === "half_day"
      ).length;

      const workingDays = present + absent + halfDay;

      const percentage =
        workingDays === 0
          ? 0
          : ((present + halfDay * 0.5) / workingDays) * 100;

      return {
        id: employee.id,
        employeeCode: employee.employee_code,
        name: `${employee.first_name} ${employee.last_name ?? ""}`.trim(),
        present,
        absent,
        leave,
        halfDay,
        percentage: Number(percentage.toFixed(1)),
      };
    });
  }, [employees, records]);

  // Export a fresh snapshot of only the selected day; monthly export functions are unchanged.
  async function exportDailyAttendance(format: "excel" | "pdf") {
    if (!isAdmin || dailyExportLock.current) return;
    const date = selectedDate;
    const roster = effectiveView === "all"
      ? employees
      : employees.filter((employee) => employee.id === effectiveSelectedEmployee);
    if (!roster.length) {
      setDailyExportError("Select an employee before exporting.");
      return;
    }

    const scope = effectiveView === "all"
      ? "All employees"
      : `${roster[0].first_name} ${roster[0].last_name ?? ""}`.trim();
    const dateQuery = encodeURIComponent(date);
    const dateLabel = new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    dailyExportLock.current = true;
    setDailyExportBusy(format);
    setDailyExportError("");

    try {
      const attendanceResponse = await fetch(`${API_URL}?date=${dateQuery}`, {
        headers: authHeaders(),
        cache: "no-store",
      });
      const attendanceData: { success?: boolean; attendance?: AttendanceRecord[]; message?: string } =
        await attendanceResponse.json();
      if (!attendanceResponse.ok || attendanceData.success !== true || !Array.isArray(attendanceData.attendance)) {
        throw new Error(attendanceData.message || "Unable to load daily attendance.");
      }

      const breakResponse = await fetch(`${API_URL}/breaks?date=${dateQuery}`, {
        headers: authHeaders(),
        cache: "no-store",
      });
      const breakData: { success?: boolean; breaks?: AttendanceBreak[]; message?: string } =
        await breakResponse.json();
      if (!breakResponse.ok || breakData.success !== true || !Array.isArray(breakData.breaks)) {
        throw new Error(breakData.message || "Unable to load daily break records.");
      }

      const { rows, counts } = buildDailyReport(date, roster, attendanceData.attendance, breakData.breaks);
      const summary = [
        ["Total employees", rows.length],
        ["Present", counts.present],
        ["Absent", counts.absent],
        ["Leave", counts.leave],
        ["Half day", counts.half_day],
        ["Not recorded", counts.not_recorded],
      ] as const;
      const filename = `WorkGuard360_Daily_Attendance_${date}${effectiveView === "individual" ? "_" + roster[0].employee_code.replace(/[^a-zA-Z0-9_-]/g, "_") : ""}`;
      const durationNote = "Durations are hours:minutes. Only completed recorded breaks are deducted; incomplete records are flagged.";

      if (format === "excel") {
        const details = [
          ["Date", "Employee code", "Employee name", "Status", "Check-in", "Check-out",
            "Total working time", "Completed break time", "Net working time", "Remarks"],
          ...rows.map((row) => [
            date, row.code, row.name, dailyStatusLabel(row.status), row.checkIn, row.checkOut,
            row.grossMinutes === null ? "-" : row.grossMinutes / 1440,
            row.breakMinutes === null ? "-" : row.breakMinutes / 1440,
            row.netMinutes === null ? "-" : row.netMinutes / 1440,
            dailyRemarks(row),
          ]),
        ];
        const detailSheet = XLSX.utils.aoa_to_sheet(details);
        detailSheet["!cols"] = [14, 18, 28, 17, 14, 14, 21, 23, 21, 50].map((wch) => ({ wch }));
        detailSheet["!autofilter"] = { ref: `A1:J${details.length}` };
        for (let r = 1; r < details.length; r++) {
          for (const c of [6, 7, 8]) {
            const cell = detailSheet[XLSX.utils.encode_cell({ r, c })];
            if (cell?.t === "n") cell.z = "[h]:mm";
          }
        }
        const summarySheet = XLSX.utils.aoa_to_sheet([
          ["NEW LINE PRINTERS - DAILY ATTENDANCE"],
          ["Date", date],
          ["Scope", scope],
          [],
          ["Status", "Employees"],
          ...summary.map(([label, value]) => [label, value]),
          [],
          [durationNote],
        ]);
        summarySheet["!cols"] = [{ wch: 43 }, { wch: 30 }];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, detailSheet, "Daily Attendance");
        XLSX.utils.book_append_sheet(workbook, summarySheet, "Daily Summary");
        XLSX.writeFile(workbook, filename + ".xlsx");
      } else {
        // Use the same original company logo asset as the WorkGuard360 login screen.
        const logoResponse = await fetch(companyLogo);
        if (!logoResponse.ok) throw new Error("Unable to load the official company logo.");
        const logoBytes = new Uint8Array(await logoResponse.arrayBuffer());

        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const margin = 12;
        const contentWidth = pageWidth - margin * 2;
        const navy: [number, number, number] = [26, 43, 66];
        const muted: [number, number, number] = [90, 105, 125];
        const brandRed: [number, number, number] = [223, 0, 11];
        type Tone = { fill: [number, number, number]; ink: [number, number, number] };
        const tones: Record<DailyReportStatus | "total", Tone> = {
          total: { fill: [237, 244, 252], ink: [31, 76, 133] },
          present: { fill: [231, 247, 239], ink: [13, 111, 65] },
          absent: { fill: [253, 235, 236], ink: [184, 35, 53] },
          leave: { fill: [255, 247, 226], ink: [154, 104, 11] },
          half_day: { fill: [232, 240, 255], ink: [43, 87, 181] },
          not_recorded: { fill: [241, 244, 248], ink: [83, 97, 116] },
        };
        const summaryKeys: Array<DailyReportStatus | "total"> =
          ["total", "present", "absent", "leave", "half_day", "not_recorded"];

        // Header: full official emblem, company name and tagline are already in the asset.
        const logo = doc.getImageProperties(logoBytes);
        const logoWidth = 79;
        doc.addImage(logoBytes, "PNG", margin, 7, logoWidth, logoWidth * logo.height / logo.width);
        doc.setTextColor(...navy);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(18);
        doc.text("DAILY ATTENDANCE REPORT", pageWidth - margin, 14, { align: "right" });
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...muted);
        doc.setFontSize(10);
        doc.text(`Report date: ${dateLabel}`, pageWidth - margin, 22, { align: "right" });
        doc.setFontSize(9);
        const scopeLines: string[] = doc.splitTextToSize(`Scope: ${scope}`, 140);
        doc.text(scopeLines, pageWidth - margin, 28, { align: "right", lineHeightFactor: 1.12 });
        doc.setDrawColor(...brandRed);
        doc.setLineWidth(0.65);
        doc.line(margin, 37, pageWidth - margin, 37);

        // Summary cards use the same actual counts included in the Excel report.
        const cardGap = 3;
        const cardWidth = (contentWidth - cardGap * (summary.length - 1)) / summary.length;
        summary.forEach(([label, value], index) => {
          const x = margin + index * (cardWidth + cardGap);
          const tone = tones[summaryKeys[index]];
          doc.setFillColor(...tone.fill);
          doc.roundedRect(x, 42, cardWidth, 20, 2, 2, "F");
          doc.setTextColor(...tone.ink);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.text(label, x + 4, 48.7);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(18);
          doc.text(String(value), x + 4, 57.5);
        });
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...navy);
        doc.setFontSize(11);
        doc.text("Employee Attendance Details", margin, 70);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...muted);
        doc.setFontSize(8);
        doc.text(durationNote, margin, 75);

        autoTable(doc, {
          startY: 79,
          head: [["Code", "Employee", "Status", "Check-in", "Check-out",
            "Total time", "Break time", "Net time", "Remarks"]],
          body: rows.map((row) => [
            row.code, row.name, dailyStatusLabel(row.status), row.checkIn, row.checkOut,
            dailyDuration(row.grossMinutes), dailyDuration(row.breakMinutes),
            dailyDuration(row.netMinutes), dailyRemarks(row),
          ]),
          theme: "striped",
          headStyles: { fillColor: navy, textColor: 255, fontStyle: "bold" },
          alternateRowStyles: { fillColor: [246, 248, 252] },
          styles: { fontSize: 8, cellPadding: 2.5, overflow: "linebreak", valign: "middle", textColor: navy },
          columnStyles: {
            0: { cellWidth: 23 }, 1: { cellWidth: 36 }, 2: { cellWidth: 26 },
            3: { cellWidth: 22, halign: "center" }, 4: { cellWidth: 22, halign: "center" },
            5: { cellWidth: 20, halign: "center" }, 6: { cellWidth: 20, halign: "center" },
            7: { cellWidth: 20, halign: "center" }, 8: { cellWidth: "auto" },
          },
          margin: { top: 24, left: margin, right: margin, bottom: 15 },
          didParseCell: (data) => {
            if (data.section !== "body") return;
            if (data.column.index === 2) {
              const row = rows[data.row.index];
              if (row) {
                const tone = tones[row.status];
                data.cell.styles.fillColor = tone.fill;
                data.cell.styles.textColor = tone.ink;
                data.cell.styles.fontStyle = "bold";
              }
            }
            if (data.column.index === 7) data.cell.styles.fontStyle = "bold";
          },
          didDrawPage: (data) => {
            if (data.pageNumber > 1) {
              const smallLogoWidth = 43;
              doc.addImage(logoBytes, "PNG", margin, 4, smallLogoWidth, smallLogoWidth * logo.height / logo.width);
              doc.setFont("helvetica", "bold");
              doc.setTextColor(...navy);
              doc.setFontSize(10);
              doc.text("DAILY ATTENDANCE REPORT", pageWidth - margin, 10, { align: "right" });
              doc.setFont("helvetica", "normal");
              doc.setTextColor(...muted);
              doc.setFontSize(8);
              doc.text(dateLabel, pageWidth - margin, 15, { align: "right" });
              doc.setDrawColor(...brandRed);
              doc.setLineWidth(0.45);
              doc.line(margin, 20, pageWidth - margin, 20);
            }
          },
        });

        // Footer on each page, including continuation pages.
        const totalPages = doc.getNumberOfPages();
        for (let page = 1; page <= totalPages; page++) {
          doc.setPage(page);
          doc.setDrawColor(220, 226, 234);
          doc.setLineWidth(0.25);
          doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          doc.setTextColor(...muted);
          doc.text("WorkGuard360 | Attendance Management", margin, pageHeight - 6);
          doc.text(`Page ${page} of ${totalPages}`, pageWidth - margin, pageHeight - 6, { align: "right" });
        }
        doc.save(filename + ".pdf");
      }
    } catch (err) {
      setDailyExportError(err instanceof Error ? err.message : "Unable to export daily attendance.");
    } finally {
      setDailyExportBusy("");
      dailyExportLock.current = false;
    }
  }

  // Excel export function.
  function exportAttendanceExcel() {
    const exportRecords =
      effectiveView === "all"
        ? records
        : records.filter(
            (record) => record.employee_id === effectiveSelectedEmployee
          );

    const exportEmployees =
      effectiveView === "all"
        ? employeeMonthlyReports
        : employeeMonthlyReports.filter(
            (employee) => employee.id === effectiveSelectedEmployee
          );

    // Worksheet 1: Attendance Details.
    const attendanceRows = [
      [
        "Employee Code",
        "Employee Name",
        "Date",
        "Status",
        "Check In",
        "Check Out",
        "Notes",
      ],

      ...exportRecords.map((record) => [
        record.employee_code,
        `${record.first_name} ${record.last_name ?? ""}`.trim(),
        String(record.attendance_date).slice(0, 10),
        STATUS_LABELS[record.status],
        record.check_in
          ? new Date(record.check_in).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "",
        record.check_out
          ? new Date(record.check_out).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "",
        record.notes ?? "",
      ]),
    ];

    // Worksheet 2: Employee Summary.
    const summaryRows = [
      [
        "Employee Code",
        "Employee Name",
        "Present",
        "Absent",
        "Leave",
        "Half Day",
        "Attendance Percentage",
      ],

      ...exportEmployees.map((employee) => [
        employee.employeeCode,
        employee.name,
        employee.present,
        employee.absent,
        employee.leave,
        employee.halfDay,
        `${employee.percentage}%`,
      ]),
    ];

    const workbook = XLSX.utils.book_new();

    const attendanceSheet = XLSX.utils.aoa_to_sheet(attendanceRows);
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);

    attendanceSheet["!cols"] = [
      { wch: 18 },
      { wch: 25 },
      { wch: 15 },
      { wch: 15 },
      { wch: 15 },
      { wch: 15 },
      { wch: 30 },
    ];

    summarySheet["!cols"] = [
      { wch: 18 },
      { wch: 25 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 25 },
    ];

    XLSX.utils.book_append_sheet(
      workbook,
      attendanceSheet,
      "Attendance Details"
    );

    XLSX.utils.book_append_sheet(
      workbook,
      summarySheet,
      "Employee Summary"
    );

    const filename = `WorkGuard360_Attendance_${monthKey}.xlsx`;

    XLSX.writeFile(workbook, filename);
  }
    // PDF export function.
  function exportAttendancePDF() {
    if (effectiveView === "individual" && !effectiveSelectedEmployee) {
      setError("Please select an employee before exporting.");
      return;
    }

    const exportRecords =
      effectiveView === "all"
        ? records
        : records.filter(
            (record) => record.employee_id === effectiveSelectedEmployee
          );

    const exportEmployees =
      effectiveView === "all"
        ? employeeMonthlyReports
        : employeeMonthlyReports.filter(
            (employee) => employee.id === effectiveSelectedEmployee
          );

    const selectedEmployeeDetails = employees.find(
      (employee) => employee.id === effectiveSelectedEmployee
    );

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    // Company heading.
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text("WORKGUARD 360", 14, 18);

    doc.setFontSize(14);
    doc.text("ATTENDANCE REPORT", 14, 27);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`Reporting Month: ${monthTitle}`, 14, 35);

    if (effectiveView === "individual" && selectedEmployeeDetails) {
      const employeeName =
        `${selectedEmployeeDetails.first_name} ${
          selectedEmployeeDetails.last_name ?? ""
        }`.trim();

      doc.text(`Employee: ${employeeName}`, 14, 42);
      doc.text(
        `Employee Code: ${selectedEmployeeDetails.employee_code}`,
        14,
        48
      );
    } else {
      doc.text("Report Type: All Employees", 14, 42);
    }

    // Monthly attendance statistics.
    const statsY = effectiveView === "individual" ? 58 : 53;

    const stats = [
      ["Present", monthlyStats.present],
      ["Absent", monthlyStats.absent],
      ["Leave", monthlyStats.leave],
      ["Half Day", monthlyStats.half_day],
    ];

    const boxWidth = 55;
    const boxGap = 5;

    stats.forEach(([label, value], index) => {
      const x = 14 + index * (boxWidth + boxGap);

      doc.setDrawColor(190, 190, 190);
      doc.roundedRect(x, statsY, boxWidth, 17, 2, 2);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(String(label), x + 4, statsY + 6);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(String(value), x + 4, statsY + 13);
    });

    // Employee-wise monthly summary.
    const summaryStartY = statsY + 25;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Monthly Employee Summary", 14, summaryStartY);

    autoTable(doc, {
      startY: summaryStartY + 4,
      head: [[
        "Employee Code",
        "Employee Name",
        "Present",
        "Absent",
        "Leave",
        "Half Day",
        "Attendance %",
      ]],
      body: exportEmployees.map((employee) => [
        employee.employeeCode,
        employee.name,
        employee.present,
        employee.absent,
        employee.leave,
        employee.halfDay,
        `${employee.percentage}%`,
      ]),
      theme: "grid",
      headStyles: {
        fillColor: [35, 55, 85],
        textColor: 255,
        fontStyle: "bold",
      },
      styles: {
        fontSize: 8,
        cellPadding: 3,
      },
      margin: { left: 14, right: 14 },
    });

    // Detailed attendance records.
    doc.addPage();

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Daily Attendance Details", 14, 18);

    const sortedRecords = [...exportRecords].sort((a, b) => {
      const dateCompare = a.attendance_date.localeCompare(
        b.attendance_date
      );

      if (dateCompare !== 0) return dateCompare;

      return a.employee_code.localeCompare(b.employee_code);
    });

    autoTable(doc, {
      startY: 24,
      head: [[
        "Employee Code",
        "Employee Name",
        "Date",
        "Status",
        "Check In",
        "Check Out",
        "Notes",
      ]],
      body: sortedRecords.map((record) => [
        record.employee_code,
        `${record.first_name} ${record.last_name ?? ""}`.trim(),
        String(record.attendance_date).slice(0, 10),
        STATUS_LABELS[record.status],
        record.check_in
          ? new Date(record.check_in).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "-",
        record.check_out
          ? new Date(record.check_out).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "-",
        record.notes ?? "-",
      ]),
      theme: "grid",
      headStyles: {
        fillColor: [35, 55, 85],
        textColor: 255,
        fontStyle: "bold",
      },
      styles: {
        fontSize: 8,
        cellPadding: 3,
        overflow: "linebreak",
      },
      columnStyles: {
        6: { cellWidth: 45 },
      },
      margin: { left: 14, right: 14 },
      didDrawPage: () => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.text(
          "WorkGuard 360 | Confidential Attendance Report",
          14,
          pageHeight - 8
        );
      },
    });

    // Add authorization/signature section after the detail table.
    const lastTableY =
      (doc as jsPDF & {
        lastAutoTable?: { finalY: number };
      }).lastAutoTable?.finalY ?? 30;

    let signatureY = lastTableY + 25;

    if (signatureY > pageHeight - 25) {
      doc.addPage();
      signatureY = 35;
    }

    doc.setDrawColor(80, 80, 80);

    doc.line(14, signatureY, 75, signatureY);
    doc.line(110, signatureY, 171, signatureY);
    doc.line(205, signatureY, 270, signatureY);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);

    doc.text("Prepared By", 14, signatureY + 6);
    doc.text("Verified By", 110, signatureY + 6);
    doc.text("Authorized Signature", 205, signatureY + 6);

    doc.setFontSize(8);
    doc.text(
      `Generated on: ${new Date().toLocaleDateString("en-IN")}`,
      14,
      pageHeight - 8
    );

    // Page numbers.
    const totalPages = doc.getNumberOfPages();

    for (let page = 1; page <= totalPages; page++) {
      doc.setPage(page);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);

      doc.text(
        `Page ${page} of ${totalPages}`,
        pageWidth - 14,
        pageHeight - 8,
        { align: "right" }
      );
    }

    const employeeCode =
      selectedEmployeeDetails?.employee_code ?? "Employee";

    const filename =
      effectiveView === "all"
        ? `WorkGuard360_Attendance_${monthKey}.pdf`
        : `WorkGuard360_${employeeCode}_${monthKey}.pdf`;

    doc.save(filename);
  }

  // Initialize editor with existing attendance.
  useEffect(() => {
    const nextDrafts: Record<string, AttendanceDraft> = {};

    const existingRecords = recordsByDate[selectedDate] ?? [];

    const visibleEmployees =
      effectiveView === "all"
        ? employees
        : employees.filter(
            (employee) => employee.id === effectiveSelectedEmployee
          );

    visibleEmployees.forEach((employee) => {
      const existing = existingRecords.find(
        (record) => record.employee_id === employee.id
      );

      nextDrafts[employee.id] = {
        status: existing?.status ?? "",
        check_in: getTime(existing?.check_in ?? null),
        check_out: getTime(existing?.check_out ?? null),
        notes: existing?.notes ?? "",
      };
    });

    setDrafts(nextDrafts);
  }, [
    records,
    recordsByDate,
    selectedDate,
    employees,
    view,
    selectedEmployee,
  ]);

  function changeMonth(amount: number) {
    const next = new Date(year, monthIndex + amount, 1);

    setMonthDate(next);
    setSelectedDate(localDateString(next));
    setError("");
    setSuccess("");
  }

  function changeDraft(
    employeeId: string,
    field: keyof AttendanceDraft,
    value: string
  ) {
    setDrafts((previous) => ({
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

  function getDaySummary(date: string): AttendanceStatus[] {
    const dayRecords = recordsByDate[date] ?? [];

    if (effectiveView === "individual") {
      const individualRecord = dayRecords.find(
        (record) => record.employee_id === effectiveSelectedEmployee
      );

      return individualRecord ? [individualRecord.status] : [];
    }

    return Array.from(
      new Set(dayRecords.map((record) => record.status))
    );
  }

  function selectCalendarDay(day: number) {
    const date = `${year}-${String(monthIndex + 1).padStart(
      2,
      "0"
    )}-${String(day).padStart(2, "0")}`;

    setSelectedDate(date);
    setSuccess("");
    setError("");
  }

  // Save or update attendance.
  async function saveAttendance(employeeId: string) {
    const draft = drafts[employeeId];

    if (!draft?.status) {
      setError("Please select an attendance status.");
      return;
    }

    if (
      (draft.status === "present" || draft.status === "half_day") &&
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

    const timestamp = (time: string) =>
      time ? `${selectedDate}T${time}:00+05:30` : null;

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: authHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          employee_id: employeeId,
          attendance_date: selectedDate,
          status: draft.status,

          check_in:
            draft.status === "present" || draft.status === "half_day"
              ? timestamp(draft.check_in)
              : null,

          check_out:
            draft.status === "present" || draft.status === "half_day"
              ? timestamp(draft.check_out)
              : null,

          notes: draft.notes,
        }),
      });

      const data: {
        success?: boolean;
        message?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to save attendance.");
      }

      const refreshed = await fetch(`${API_URL}?month=${monthKey}`, {
        headers: authHeaders(),
      });

      const refreshedData: {
        attendance?: AttendanceRecord[];
        message?: string;
      } = await refreshed.json();

      if (!refreshed.ok) {
        throw new Error(
          refreshedData.message || "Attendance saved, but refresh failed."
        );
      }

      setRecords(refreshedData.attendance ?? []);
      setSuccess("Attendance saved successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save attendance."
      );
    } finally {
      setSavingId("");
    }
  }

  // Employee self-service check-in/check-out for today's attendance.
  async function submitSelfAttendance(action: "check-in" | "check-out") {
    if (isAdmin || !user.employeeId) return;

    const today = localDateString(new Date());
    if (selectedDate !== today) {
      setError("Check-in and check-out are available only for today.");
      return;
    }

    const confirmationMessage =
      action === "check-in"
        ? "Are you sure you want to check in now? The current time will be recorded."
        : "Are you sure you want to check out now? Your daily working duration will be calculated from your check-in and check-out times.";

    if (!window.confirm(confirmationMessage)) {
      return;
    }

    setSelfAttendanceLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(`${API_URL}/${action}`, {
        method: "POST",
        headers: authHeaders(),
      });

      const data: { success?: boolean; message?: string } = await response.json();
      if (!response.ok) {
        throw new Error(data.message || `Unable to ${action}.`);
      }

      const refreshed = await fetch(`${API_URL}?month=${encodeURIComponent(monthKey)}`, {
        headers: authHeaders(),
      });
      const refreshedData: { attendance?: AttendanceRecord[]; message?: string } =
        await refreshed.json();

      if (!refreshed.ok) {
        throw new Error(refreshedData.message || "Attendance was saved, but the calendar could not refresh.");
      }

      setRecords(refreshedData.attendance ?? []);
      setSuccess(data.message || (action === "check-in" ? "Checked in successfully." : "Checked out successfully."));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to ${action}.`);
    } finally {
      setSelfAttendanceLoading(false);
    }
  }

  async function submitBreakAction(
    breakType: BreakType,
    action: "start" | "end"
  ) {
    if (isAdmin || !user.employeeId) return;

    const today = localDateString(new Date());
    if (selectedDate !== today) {
      setError("Breaks can only be recorded for today.");
      return;
    }

    const actionKey = `${breakType}-${action}`;
    setBreakActionLoading(actionKey);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `${API_URL}/breaks/${breakType}/${action}`,
        {
          method: "POST",
          headers: authHeaders(),
        }
      );

      const data: { success?: boolean; message?: string; break?: AttendanceBreak } =
        await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to record break.");
      }

      const refreshed = await fetch(
        `${API_URL}/breaks?date=${encodeURIComponent(selectedDate)}`,
        { headers: authHeaders() }
      );
      const refreshedData: {
        breaks?: AttendanceBreak[];
        message?: string;
      } = await refreshed.json();

      if (!refreshed.ok) {
        throw new Error(refreshedData.message || "Break saved, but records could not refresh.");
      }

      setBreakRecords(refreshedData.breaks ?? []);
      setSuccess(data.message || "Break record saved successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record break.");
    } finally {
      setBreakActionLoading("");
    }
  }

  const selectedDateLabel = new Date(
    `${selectedDate}T12:00:00`
  ).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const visibleEmployees =
    effectiveView === "all"
      ? employees
      : employees.filter(
          (employee) => employee.id === effectiveSelectedEmployee
        );

  const visibleReports = employeeMonthlyReports.filter(
    (employee) => effectiveView === "all" || employee.id === effectiveSelectedEmployee
  );
  const holidaysByDate = Object.fromEntries(
  holidays.map((holiday) => [
    String(holiday.holiday_date).slice(0, 10),
    holiday,
  ])
);

  const calendarIcon = <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2m4 0h2m-8 4h2m4 0h2"/></svg>;
  const reviewIcon = <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1" fill="white"/><path d="m9 14 2 2 4-5"/></svg>;

  return (
    <section className="attendance-calendar-section">
      <div className="wg-att-header">
        <div className="wg-att-header-top">
          <div className="wg-att-heading">
            <span className="wg-att-calendar-icon" aria-hidden="true">{calendarIcon}</span>
            <div><h2>Attendance Calendar</h2><p>{isAdmin ? "View and manage employee attendance by date." : "View your attendance by date."}</p></div>
          </div>
          <div className="regularization-toolbar" >
        <button type="button" className="regularization-apply-button" onClick={() => setPtoOpen(true)}><span aria-hidden="true" className="wg-att-action-icon">{calendarIcon}</span>PTO</button>
        {isAdmin && (
          <button type="button" className="regularization-apply-button" onClick={() => {
            setRegularizationError('');
            setRegularizationModal('admin');
          }}>
            <span aria-hidden="true" className="wg-att-action-icon">{reviewIcon}</span>Regularizations{regularizations.filter(item => item.status === 'pending').length > 0
              ? ` (${regularizations.filter(item => item.status === 'pending').length})` : ''}
          </button>
        )}
      </div>
        </div>
        <div className="wg-att-header-bottom">
          <div className="calendar-month-navigation">
        <button type="button" onClick={() => changeMonth(-1)}>
          ‹
        </button>

        <h3>{monthTitle}</h3>

        <button type="button" onClick={() => changeMonth(1)}>
          ›
        </button>

        <button
          type="button"
          className="calendar-today-button"
          onClick={() => {
            const today = new Date();

            setMonthDate(today);
            setSelectedDate(localDateString(today));
            setError("");
            setSuccess("");
          }}
        >
          Today
        </button>
      </div>
          {isAdmin && <div className="attendance-view-switch">
          <button
            type="button"
            className={effectiveView === "all" ? "active" : ""}
            onClick={() => {
              setView("all");
              setError("");
              setSuccess("");
            }}
          >
            All Employees
          </button>

          <button
            type="button"
            className={effectiveView === "individual" ? "active" : ""}
            onClick={() => {
              setView("individual");
              setError("");
              setSuccess("");
            }}
          >
            Individual
          </button>
        </div>}
        </div>
      </div>
      {/* Individual employee selection */}
      {isAdmin && effectiveView === "individual" && (
        <div className="calendar-employee-filter">
          <label htmlFor="calendar-employee">Select Employee</label>

          <select
            id="calendar-employee"
            value={selectedEmployee}
            onChange={(event) => setSelectedEmployee(event.target.value)}
          >
            <option value="">Choose an employee</option>

            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.employee_code} - {employee.first_name}{" "}
                {employee.last_name ?? ""}
              </option>
            ))}
          </select>
        </div>
      )}

      {ptoOpen && createPortal(
        <div className="regularization-modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) setPtoOpen(false); }} style={{display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <section role="dialog" aria-modal="true" aria-label="PTO" className="wg-pto-modal">
            <LeaveManagement employees={employees} user={user} onClose={()=>setPtoOpen(false)} />
          </section>
        </div>, document.body)}
      {regularizationSuccess && <p role="status" className="regularization-success">{regularizationSuccess}</p>}
      {regularizationError && !regularizationModal && <p role="alert" className="regularization-error">{regularizationError}</p>}

      {regularizationModal && createPortal(
        <div className="regularization-modal-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !regularizationBusy) setRegularizationModal(null);
        }}>
          <div ref={regularizationDialogRef} className="regularization-modal" role="dialog" aria-modal="true"
            aria-labelledby="regularization-modal-title" aria-describedby="regularization-modal-description">
            <div className="regularization-modal-header">
              <div>
                <h3 id="regularization-modal-title">{regularizationModal === 'admin' ? 'Review Regularizations' : 'Attendance Regularization'}</h3>
                <p id="regularization-modal-description">{regularizationModal === 'admin' ? 'Review employee correction requests.' : `Attendance date: ${selectedDate}`}</p>
              </div>
              <button type="button" className="regularization-modal-close" aria-label="Close dialog"
                disabled={regularizationBusy} onClick={() => setRegularizationModal(null)}>×</button>
            </div>
            {regularizationModal === 'form' && (
              <form onSubmit={(event) => { event.preventDefault(); if (canApplyRegularization) void submitRegularization(); }}>
                <div className="wg-reg-date"><strong>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-IN", {weekday:"long",day:"numeric",month:"long",year:"numeric"})}</strong><span>Absent</span></div>
                <label htmlFor="regularization-reason">Reason for regularization</label>
                <textarea id="regularization-reason" required minLength={5} maxLength={1000} rows={5}
                  value={regularizationReason} onChange={(event) => setRegularizationReason(event.target.value)}
                  placeholder="Explain why you missed check-in or check-out" />
                <div className="regularization-modal-count">{regularizationReason.length}/1000 characters</div>
                <div className="wg-reg-workflow"><strong>Approval workflow</strong><p>Submit → Admin review → Decision</p><small>Your attendance changes only after approval and record correction.</small></div>
                {regularizationError && <p className="regularization-error" role="alert">{regularizationError}</p>}
                <div className="regularization-modal-actions">
                  <button type="button" className="regularization-cancel-button" disabled={regularizationBusy}
                    onClick={() => { setRegularizationModal(null); setRegularizationReason(''); setRegularizationError(''); }}>Cancel</button>
                  <button type="submit" disabled={regularizationBusy || !canApplyRegularization || regularizationReason.trim().length < 5}>
                    {regularizationBusy ? 'Submitting…' : 'Submit Request'}
                  </button>
                </div>
              </form>
            )}
            {regularizationModal === 'info' && (
              <>
                <p className="regularization-modal-message">{regularizationInfo}</p>
                <div className="regularization-modal-actions">
                  <button type="button" onClick={() => setRegularizationModal(null)}>OK</button>
                </div>
              </>
            )}
            {regularizationModal === 'admin' && (
              <>
                {regularizationError && <p role="alert" className="regularization-error">{regularizationError}</p>}
                {regularizations.length === 0 && <p>No regularization requests yet.</p>}
                <div className="regularization-modal-request-list">
                  {regularizations.map(item => (
                    <div className="regularization-item" key={item.id} {...regularizationReads.passive(item)}>
                      <div>
                        <strong>{String(item.attendance_date).slice(0, 10)}</strong> · {item.first_name} {item.last_name ?? ''} ({item.employee_code})
                        <span className={`regularization-status ${item.status}`}>{item.status}</span>
                        <p>{item.reason}</p>
                        {item.review_comment && <p>Admin comment: {item.review_comment}</p>}
                      </div>
                      {item.status === 'pending' && (
                        <div className="regularization-actions">
                          <button type="button" disabled={regularizationBusy} onClick={() => void reviewRegularization(item.id, 'approved')}>Approve</button>
                          <button type="button" disabled={regularizationBusy} onClick={() => void reviewRegularization(item.id, 'rejected')}>Reject</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="regularization-modal-actions">
                  <button type="button" disabled={regularizationBusy} onClick={() => setRegularizationModal(null)}>Close</button>
                </div>
              </>
            )}
          </div>
        </div>, document.body
      )}

      {/* Calendar legend */}
      
{/* Calendar legend */}
<div className="calendar-legend">
  <span className="legend-present">Present</span>
  <span className="legend-absent">Absent</span>
  <span className="legend-leave">Leave</span>
  <span className="legend-half-day">Half Day</span>
  <span className="legend-holiday">Company Holiday</span>
  <span className="legend-sunday">Sunday</span>
  <span className="legend-special-present">Special Day Present</span>
</div>


      {/* Calendar grid */}
      <div className="attendance-calendar-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
          (day) => (
            <div className="calendar-weekday" key={day}>
              {day}
            </div>
          )
        )}

        {calendarDays.map((day, index) => {
          if (day === null) {
            return (
              <div
                className="calendar-empty"
                key={`empty-${index}`}
              />
            );
          }

          const date = `${year}-${String(monthIndex + 1).padStart(
            2,
            "0"
          )}-${String(day).padStart(2, "0")}`;

          const statuses = getDaySummary(date);
          const isSelected = selectedDate === date;
          const holiday = holidaysByDate[date];
          const isSunday = new Date(year, monthIndex, day).getDay() === 0;
          const dayRecords = (recordsByDate[date] ?? []).filter(
            record => effectiveView === "all" || record.employee_id === effectiveSelectedEmployee
          );
          const isSpecialPresent = statuses.includes("present") && (isSunday || Boolean(holiday));
          const displayStatuses: AttendanceStatus[] = dayRecords.length > 0
            ? ["present", "absent", ...statuses.filter(status => status !== "present" && status !== "absent")]
            : [];
          const counts = displayStatuses.map(status => ({
            status,
            count: dayRecords.filter(record => record.status === status).length,
            tone: status === "present" && isSpecialPresent ? "special-present" : status,
            label: status === "present" && isSpecialPresent ? "Special present" : STATUS_LABELS[status],
          }));
          const request = !isAdmin ? regularizations.find(item => String(item.attendance_date).slice(0, 10) === date) : undefined;
          const age = Math.round((Date.parse(`${todayIndia}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);
          const eligible = !isAdmin && statuses.includes("absent") && age >= 1 && age <= 10 && !request;
          return (
            <div className="wg-date-slot" key={date}>
            <button
              type="button"
              className={`calendar-day wg-premium-day ${isSelected ? "selected" : ""} ${holiday ? "company-holiday-day" : ""} ${isSunday ? "sunday-day" : ""} ${isSpecialPresent ? "special-present-day" : ""} ${effectiveView === "individual" && statuses.length ? `attendance-filled-${statuses[0]}` : ""}`}
              aria-pressed={isSelected}
              aria-label={`${date}${holiday ? `, ${holiday.holiday_name}` : isSunday ? ", Sunday" : ""}${counts.map(item => `, ${item.count} ${item.label}`).join("")}`}
              onPointerMove={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                event.currentTarget.style.setProperty("--glow-x", `${event.clientX - rect.left}px`);
                event.currentTarget.style.setProperty("--glow-y", `${event.clientY - rect.top}px`);
              }}
              onClick={() => selectCalendarDay(day)}
            >
              <span className="wg-day-top">
                <span className="calendar-day-number">{String(day).padStart(2, "0")}</span>
                {holiday ? <span className="calendar-holiday-name">{holiday.holiday_name}</span> : isSunday ? <span className="wg-day-holiday">Sunday</span> : null}
              </span>
              {effectiveView === "all" && counts.length > 0 && <>
                <span className="wg-day-counts">
                  {counts.map(item => <span key={item.status} className={`wg-day-count ${item.tone}`}><b>{item.count}</b> {item.label}</span>)}
                </span>
                <span className="wg-day-track" aria-hidden="true">
                  {counts.map(item => <span key={item.status} className={item.tone} style={{flexGrow: item.count}} />)}
                </span>
                {effectiveView === "all" && <span className="wg-day-total">{dayRecords.length} {dayRecords.length === 1 ? "record" : "records"}</span>}
              </>}
            </button>
            {eligible && <button type="button" className="wg-reg-action" disabled={regularizationBusy} aria-label={`Apply for regularization on ${date}`} onClick={() => { selectCalendarDay(day); openRegularizationForDate(date); }}>Apply</button>}
            {request && <span className={`wg-reg-state ${request.status}`}>
              {request.status === "pending" ? "Applied" : request.status === "approved" ? (statuses.includes("present") ? "Approved ✓" : "Approved") : "Rejected"}
            </span>}
            </div>
          );
        })}
      </div>

      {/* Monthly statistics */}
      <div className="calendar-statistics">
        <div className="calendar-stat present">
          <span>Present</span>
          <strong>{monthlyStats.present}</strong>
        </div>

        <div className="calendar-stat absent">
          <span>Absent</span>
          <strong>{monthlyStats.absent}</strong>
        </div>

        <div className="calendar-stat leave">
          <span>Leave</span>
          <strong>{monthlyStats.leave}</strong>
        </div>

        <div className="calendar-stat half-day">
          <span>Half Day</span>
          <strong>{monthlyStats.half_day}</strong>
        </div>
      </div>

      {!isAdmin && (
        <div className="selected-date-attendance">
          <div className="selected-date-heading">
            <div>
              <h3>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-IN", {
                weekday: "long", day: "numeric", month: "long", year: "numeric"
              })}</h3>
              <p>Your attendance details</p>
            </div>
          </div>

          {error && <p className="error-message">{error}</p>}
          {success && <p className="success-message">{success}</p>}

          {(() => {
            const ownRecord = (recordsByDate[selectedDate] ?? []).find(
              (record) => record.employee_id === effectiveSelectedEmployee
            );
            const isToday = selectedDate === localDateString(new Date());
            const isOnLeave = ownRecord?.status === "leave";

            return (
              <>
                {ownRecord ? (
                  <div className="calendar-mark-row">
                    <strong>{STATUS_LABELS[ownRecord.status]}</strong>
                    <span>Check in: {ownRecord.check_in ? getTime(ownRecord.check_in) : "—"}</span>
                    <span>Check out: {ownRecord.check_out ? getTime(ownRecord.check_out) : "—"}</span>
                    <span>
                      Net working hours: {formatWorkedDuration(
                        ownRecord.check_in,
                        ownRecord.check_out,
                        breakRecords.filter((item) => item.employee_id === user.employeeId)
                      )}
                    </span>
                    <span>Notes: {ownRecord.notes || "—"}</span>
                  </div>
                ) : (
                  <p className="empty-message">No attendance record for this date.</p>
                )}

                {isToday && (
                  <div className="self-attendance-actions">
                    <button
                      type="button"
                      className="calendar-save-button"
                      disabled={selfAttendanceLoading || Boolean(ownRecord?.check_in) || isOnLeave}
                      onClick={() => void submitSelfAttendance("check-in")}
                    >
                      {selfAttendanceLoading ? "Please wait..." : ownRecord?.check_in ? "Checked In" : "Check In"}
                    </button>
                    <button
                      type="button"
                      className="calendar-save-button"
                      disabled={selfAttendanceLoading || !ownRecord?.check_in || Boolean(ownRecord?.check_out) || isOnLeave}
                      onClick={() => void submitSelfAttendance("check-out")}
                    >
                      {ownRecord?.check_out ? "Checked Out" : "Check Out"}
                    </button>
                  </div>
                )}
                {isToday && ownRecord?.check_in && !ownRecord?.check_out && !isOnLeave && (
                  <div className="employee-break-panel">
                    <div className="selected-date-heading">
                      <div>
                        <h3>Breaks</h3>
                        <p>Optional break recording. Skipping a break will not affect attendance.</p>
                      </div>
                    </div>

                    {breakLoading ? (
                      <p className="info-message">Loading break records...</p>
                    ) : (
                      <div className="employee-break-list">
                        {BREAK_OPTIONS.map((option) => {
                          const savedBreak = breakRecords.find(
                            (item) => item.break_type === option.type &&
                              item.employee_id === user.employeeId
                          );
                          const started = Boolean(savedBreak?.break_start);
                          const ended = Boolean(savedBreak?.break_end);
                          const startKey = `${option.type}-start`;
                          const endKey = `${option.type}-end`;

                          return (
                            <div className="employee-break-row" key={option.type}>
                              <div className="employee-break-info">
                                <strong>{option.label}</strong>
                                <small>{option.time}</small>
                                <small>
                                  Start: {formatBreakTime(savedBreak?.break_start ?? null)}
                                  {" · "}
                                  End: {formatBreakTime(savedBreak?.break_end ?? null)}
                                </small>
                              </div>
                              <div className="self-attendance-actions">
                                <button
                                  type="button"
                                  className="calendar-save-button"
                                  disabled={breakActionLoading !== "" || started}
                                  onClick={() => void submitBreakAction(option.type, "start")}
                                >
                                  {breakActionLoading === startKey
                                    ? "Please wait..."
                                    : started
                                      ? "Break Started"
                                      : "Start Break"}
                                </button>
                                <button
                                  type="button"
                                  className="calendar-save-button"
                                  disabled={breakActionLoading !== "" || !started || ended}
                                  onClick={() => void submitBreakAction(option.type, "end")}
                                >
                                  {breakActionLoading === endKey
                                    ? "Please wait..."
                                    : ended
                                      ? "Break Ended"
                                      : "End Break"}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                {!isToday && <p className="info-message">Self check-in and check-out are available for today only.</p>}
              </>
            );
          })()}
        </div>
      )}

      
{/* Attendance Intelligence Studio */}

<AttendanceIntelligence
  reports={visibleReports}
  records={records.filter(
    (record) =>
      effectiveView === "all" ||
      record.employee_id === effectiveSelectedEmployee
  )}
  monthTitle={monthTitle}
  isAdmin={isAdmin}
  loading={loading}
  onExportExcel={exportAttendanceExcel}
  onExportPDF={exportAttendancePDF}
/>


      {/* Selected date attendance editor (admin only) */}
      {isAdmin && <div className="selected-date-attendance">
        <div className="selected-date-heading wg-daily-report-heading">
          <div>
            <h3>{selectedDateLabel}</h3>

            <p>
              {effectiveView === "all"
                ? "Attendance for all employees"
                : "Individual employee attendance"}
            </p>
          </div>
          <div className="wg-daily-report-actions" aria-label="Export selected date attendance">
            <button
              type="button"
              className="wg-daily-report-excel"
              disabled={Boolean(dailyExportBusy) || loading || Boolean(savingId) || visibleEmployees.length === 0}
              onClick={() => void exportDailyAttendance("excel")}
            >
              {dailyExportBusy === "excel" ? "Exporting..." : "↓ Daily Excel"}
            </button>
            <button
              type="button"
              className="wg-daily-report-pdf"
              disabled={Boolean(dailyExportBusy) || loading || Boolean(savingId) || visibleEmployees.length === 0}
              onClick={() => void exportDailyAttendance("pdf")}
            >
              {dailyExportBusy === "pdf" ? "Exporting..." : "↓ Daily PDF"}
            </button>
          </div>
        </div>
        {dailyExportError && <p className="error-message" role="alert">{dailyExportError}</p>}

        {error && <p className="error-message">{error}</p>}
        {success && <p className="success-message">{success}</p>}

        {loading ? (
          <p className="info-message">Loading attendance...</p>
        ) : effectiveView === "individual" && !effectiveSelectedEmployee ? (
          <p className="empty-message">
            Select an employee to view their attendance calendar.
          </p>
        ) : (
          <div className="calendar-attendance-list">
            {visibleEmployees.map((employee) => {
              const draft = drafts[employee.id] ?? {
                status: "",
                check_in: "",
                check_out: "",
                notes: "",
              };

              const existing = (recordsByDate[selectedDate] ?? []).find(record => record.employee_id === employee.id);
              const timed = draft.status === "present" || draft.status === "half_day";
              const dirty = draft.status !== (existing?.status ?? "") || draft.notes !== (existing?.notes ?? "") || (timed && (draft.check_in !== getTime(existing?.check_in ?? null) || draft.check_out !== getTime(existing?.check_out ?? null)));
              const busy = Boolean(savingId);
              const saved = Boolean(existing) && !dirty;
              const name = `${employee.first_name} ${employee.last_name ?? ""}`.trim();
              return (
                <div className="wg-ac-card" key={employee.id} data-status={draft.status}>
                  <div className="wg-ac-person">
                    <span className="wg-ac-avatar" aria-hidden="true">{`${employee.first_name.charAt(0)}${employee.last_name?.charAt(0) ?? ""}`.toUpperCase()}</span>
                    <div className="wg-ac-identity"><strong>{name}</strong><small>{employee.employee_code}</small></div>
                    <span className={`wg-ac-state ${dirty ? "dirty" : saved ? "saved" : ""}`} aria-live="polite">{savingId === employee.id ? "Saving…" : dirty ? "Unsaved" : saved ? "✓ Saved" : "Not saved"}</span>
                  </div>
                  <div className="wg-ac-fields">
                    <label><span>Attendance status</span><select className="wg-ac-status" aria-label={`Attendance status for ${name}`} value={draft.status} disabled={busy} onChange={event => changeDraft(employee.id, "status", event.target.value)}>
                      <option value="">Select status</option><option value="present">Present</option><option value="absent">Absent</option><option value="leave">Leave</option><option value="half_day">Half Day</option>
                    </select></label>
                    <div className="wg-ac-field"><span>Check-in</span><AttendanceTimePicker label="Check-in" value={draft.check_in} disabled={busy || draft.status === "absent" || draft.status === "leave"} onChange={value => changeDraft(employee.id, "check_in", value)} /></div>
                    <div className="wg-ac-field"><span>Check-out</span><AttendanceTimePicker label="Check-out" value={draft.check_out} disabled={busy || draft.status === "absent" || draft.status === "leave"} onChange={value => changeDraft(employee.id, "check_out", value)} /></div>
                  </div>
                  <div className="wg-ac-actions"><label><span>Notes</span><input type="text" placeholder="Add notes…" aria-label={`Attendance notes for ${name}`} value={draft.notes} disabled={busy} onChange={event => changeDraft(employee.id, "notes", event.target.value)} /></label>
                    <button type="button" className="wg-ac-save" disabled={busy || !draft.status || saved} onClick={() => void saveAttendance(employee.id)}>{savingId === employee.id ? "Saving…" : saved ? "✓ Saved" : "✓ Save"}</button>
                  </div>
                </div>
              );
            })}

            {visibleEmployees.length === 0 && (
              <p className="empty-message">
                No employees registered.
              </p>
            )}
          </div>
        )}
      </div>}

      {isAdmin && (
        <div className="selected-date-attendance admin-working-hours">
          <div className="selected-date-heading">
            <div>
              <h3>Daily Employee Working Hours</h3>
              <p>Net working time after subtracting completed recorded breaks for {selectedDateLabel}</p>
            </div>
          </div>

          {loading ? (
            <p className="info-message">Loading attendance...</p>
          ) : (
            <div className="report-table-wrapper">
              <table className="attendance-report-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Status</th>
                    <th>Check-in</th>
                    <th>Check-out</th>
                    <th>Break time</th>
                    <th>Net working hours</th>
                  </tr>
                </thead>
                <tbody>
                  {(recordsByDate[selectedDate] ?? []).map((record) => {
                    const employeeBreaks = breakRecords.filter(
                      (item) => item.employee_id === record.employee_id
                    );
                    const totalBreakMinutes = employeeBreaks.reduce((total, item) => {
                      if (!item.break_start || !item.break_end) return total;
                      const start = new Date(item.break_start).getTime();
                      const end = new Date(item.break_end).getTime();
                      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return total;
                      return total + Math.floor((end - start) / 60000);
                    }, 0);
                    return (
                      <tr key={record.id} {...attendanceReads.passive(record)}>
                        <td>
                          <strong>{`${record.first_name} ${record.last_name ?? ""}`.trim()}</strong>
                          <small>{record.employee_code}</small>
                        </td>
                        <td>{STATUS_LABELS[record.status]}</td>
                        <td>{record.check_in ? getTime(record.check_in) : "—"}</td>
                        <td>{record.check_out ? getTime(record.check_out) : "In progress"}</td>
                        <td>{Math.floor(totalBreakMinutes / 60)} hr {totalBreakMinutes % 60} min</td>
                        <td>
                          <strong>
                            {formatWorkedDuration(record.check_in, record.check_out, employeeBreaks)}
                          </strong>
                        </td>
                      </tr>
                    );
                  })}
                  {(recordsByDate[selectedDate] ?? []).length === 0 && (
                    <tr>
                      <td colSpan={6}>No attendance records for this date.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="selected-date-attendance admin-break-records">
          <div className="selected-date-heading">
            <div>
              <h3>Employee Break Records</h3>
              <p>Optional break activity for {selectedDateLabel}</p>
            </div>
          </div>

          {breakLoading ? (
            <p className="info-message">Loading break records...</p>
          ) : breakRecords.length === 0 ? (
            <p className="empty-message">No break records for this date.</p>
          ) : (
            <div className="report-table-wrapper">
              <table className="attendance-report-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Break</th>
                    <th>Start</th>
                    <th>End</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {breakRecords.map((item) => (
                    <tr key={item.id} {...breakReads.passive(item)}>
                      <td>
                        <strong>{`${item.first_name ?? ""} ${item.last_name ?? ""}`.trim()}</strong>
                        <small>{item.employee_code ?? ""}</small>
                      </td>
                      <td>
                        {BREAK_OPTIONS.find((option) => option.type === item.break_type)?.label ??
                          item.break_type}
                      </td>
                      <td>{formatBreakTime(item.break_start)}</td>
                      <td>{formatBreakTime(item.break_end)}</td>
                      <td>{item.break_end ? "Completed" : "In progress"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default AttendanceCalendar;