
import { useEffect, useMemo, useState } from "react";
import type { Employee } from "../types/employee";
import { authHeaders } from "../utils/auth";
import * as XLSX from "xlsx";

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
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
  user: {
    role: "admin" | "employee";
    employeeId: string | null;
  };
}

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  leave: "Leave",
  half_day: "Half Day",
};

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

function AttendanceCalendar({ employees, user }: AttendanceCalendarProps) {
  const isAdmin = user.role === "admin";
  const [view, setView] = useState<"all" | "individual">("all");
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);

  const [monthDate, setMonthDate] = useState(() => new Date());

  const [selectedDate, setSelectedDate] = useState(
    localDateString(new Date())
  );

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>({});
  const [breakRecords, setBreakRecords] = useState<AttendanceBreak[]>([]);
  const [breakLoading, setBreakLoading] = useState(false);
  const [breakActionLoading, setBreakActionLoading] = useState("");

  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [selfAttendanceLoading, setSelfAttendanceLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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
      const response = await fetch("http://localhost:4000/api/holidays", {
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

  return (
    <section className="attendance-calendar-section">
      {/* Heading and view selection */}
      <div className="attendance-calendar-heading">
        <div>
          <h2>Attendance Calendar</h2>
          <p>{isAdmin ? "View and manage employee attendance by date." : "View your attendance by date."}</p>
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

      {/* Month navigation */}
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

const dayRecords = recordsByDate[date] ?? [];

const hasPresent = dayRecords.some(
  (record) =>
    record.status === "present" &&
    (effectiveView === "all" || record.employee_id === effectiveSelectedEmployee)
);

const isSpecialPresent = hasPresent && (isSunday || Boolean(holiday));

          return (
            <button
              type="button"
              key={date}
              className={`calendar-day
  ${isSelected ? "selected" : ""}
  ${holiday ? "company-holiday-day" : ""}
  ${isSunday ? "sunday-day" : ""}
  ${isSpecialPresent ? "special-present-day" : ""}
`}
              onClick={() => selectCalendarDay(day)}
            >
              <span className="calendar-day-number">{day}</span>

              <div className="calendar-day-dots">
               {statuses.map((status) => (
  <span
    key={status}
    className={`calendar-dot ${
      status === "present" && isSpecialPresent
        ? "special-present"
        : status
    }`}
    title={
      status === "present" && isSpecialPresent
        ? "Present on Sunday or Company Holiday"
        : STATUS_LABELS[status]
    }
  />
))}
              </div>
              {holiday && (
  <small className="calendar-holiday-name">
    {holiday.holiday_name}
  </small>
)}

              {effectiveView === "all" && recordsByDate[date]?.length ? (
                <small>{recordsByDate[date].length} records</small>
              ) : null}
            </button>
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

      {/* Employee attendance report and Excel export */}
      <div className="employee-attendance-report">
        <div className="report-heading">
          <div>
            <h3>{isAdmin ? "Employee Attendance Report" : "My Attendance Report"}</h3>
            <p>Monthly attendance performance</p>
          </div>

         <div className="report-actions">
  <span>{monthTitle}</span>

  <button
    type="button"
    className="export-excel-button"
    onClick={exportAttendanceExcel}
  >
    ↓ Export Excel
  </button>

  <button
    type="button"
    className="export-pdf-button"
    onClick={exportAttendancePDF}
  >
    ↓ Export PDF
  </button>
</div>
        </div>

        <div className="report-table-wrapper">
          <table className="attendance-report-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Leave</th>
                <th>Half Day</th>
                <th>Attendance %</th>
              </tr>
            </thead>

            <tbody>
              {visibleReports.map((employee) => (
                <tr key={employee.id}>
                  <td>
                    <strong>{employee.name}</strong>
                    <small>{employee.employeeCode}</small>
                  </td>

                  <td className="report-present">
                    {employee.present}
                  </td>

                  <td className="report-absent">
                    {employee.absent}
                  </td>

                  <td className="report-leave">
                    {employee.leave}
                  </td>

                  <td>{employee.halfDay}</td>

                  <td>
                    <div className="attendance-percentage">
                      <strong>{employee.percentage}%</strong>

                      <div className="percentage-track">
                        <div
                          className="percentage-fill"
                          style={{
                            width: `${employee.percentage}%`,
                          }}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ))}

              {visibleReports.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    No employee records available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected date attendance editor (admin only) */}
      {isAdmin && <div className="selected-date-attendance">
        <div className="selected-date-heading">
          <div>
            <h3>{selectedDateLabel}</h3>

            <p>
              {effectiveView === "all"
                ? "Attendance for all employees"
                : "Individual employee attendance"}
            </p>
          </div>
        </div>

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

              return (
                <div className="calendar-mark-row" key={employee.id}>
                  <div className="calendar-employee-name">
                    <strong>
                      {employee.first_name} {employee.last_name ?? ""}
                    </strong>

                    <small>{employee.employee_code}</small>
                  </div>

                  <select
                    value={draft.status}
                    onChange={(event) =>
                      changeDraft(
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

                  <input
                    type="time"
                    aria-label="Check-in time"
                    value={draft.check_in}
                    disabled={
                      draft.status === "absent" ||
                      draft.status === "leave"
                    }
                    onChange={(event) =>
                      changeDraft(
                        employee.id,
                        "check_in",
                        event.target.value
                      )
                    }
                  />

                  <input
                    type="time"
                    aria-label="Check-out time"
                    value={draft.check_out}
                    disabled={
                      draft.status === "absent" ||
                      draft.status === "leave"
                    }
                    onChange={(event) =>
                      changeDraft(
                        employee.id,
                        "check_out",
                        event.target.value
                      )
                    }
                  />

                  <input
                    type="text"
                    placeholder="Notes"
                    aria-label="Attendance notes"
                    value={draft.notes}
                    onChange={(event) =>
                      changeDraft(
                        employee.id,
                        "notes",
                        event.target.value
                      )
                    }
                  />

                  <button
                    type="button"
                    className="calendar-save-button"
                    disabled={savingId === employee.id}
                    onClick={() => void saveAttendance(employee.id)}
                  >
                    {savingId === employee.id ? "Saving..." : "Save"}
                  </button>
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
                      <tr key={record.id}>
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
                    <tr key={item.id}>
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
