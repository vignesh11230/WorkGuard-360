
import { useMemo, useState } from "react";
import "./AttendanceIntelligence.css";

type Status = "present" | "absent" | "leave" | "half_day";

interface EmployeeReport {
  id: string;
  employeeCode: string;
  name: string;
  present: number;
  absent: number;
  leave: number;
  halfDay: number;
  percentage: number;
}

interface AttendanceRecord {
  id: string;
  employee_id: string;
  attendance_date: string;
  status: Status;
  check_in: string | null;
  check_out: string | null;
  notes: string | null;
}

interface Props {
  reports: EmployeeReport[];
  records: AttendanceRecord[];
  monthTitle: string;
  isAdmin: boolean;
  loading?: boolean;
  onExportExcel: () => void;
  onExportPDF: () => void;
}

const metrics = [
  { key: "present", label: "Present", icon: "✓", color: "#059669" },
  { key: "absent", label: "Absent", icon: "×", color: "#dc2626" },
  { key: "leave", label: "Leave", icon: "◇", color: "#b77908" },
  { key: "halfDay", label: "Half Day", icon: "◷", color: "#2563eb" },
] as const;

type Metric = (typeof metrics)[number]["key"];
type Filter = "all" | Metric;

const statusLabels: Record<Status, string> = {
  present: "Present",
  absent: "Absent",
  leave: "Leave",
  half_day: "Half Day",
};

function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

export default function AttendanceIntelligence({
  reports,
  records,
  monthTitle,
  isAdmin,
  loading = false,
  onExportExcel,
  onExportPDF,
}: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState("name");
  const [expanded, setExpanded] = useState<string | null>(null);

  const totals = useMemo(() => {
    return reports.reduce(
      (result, employee) => ({
        present: result.present + employee.present,
        absent: result.absent + employee.absent,
        leave: result.leave + employee.leave,
        halfDay: result.halfDay + employee.halfDay,
      }),
      { present: 0, absent: 0, leave: 0, halfDay: 0 }
    );
  }, [reports]);

  const workingDays =
    totals.present + totals.absent + totals.halfDay;

  const totalRecords = workingDays + totals.leave;

  const percentage = workingDays
    ? Number(
        (
          ((totals.present + totals.halfDay * 0.5) /
            workingDays) *
          100
        ).toFixed(1)
      )
    : 0;

  const filteredReports = useMemo(() => {
    const query = search.trim().toLowerCase();

    return reports
      .filter((employee) => {
        const matchesSearch =
          `${employee.name} ${employee.employeeCode}`
            .toLowerCase()
            .includes(query);

        const matchesStatus =
          filter === "all" || employee[filter] > 0;

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        if (sort === "highest") {
          return b.percentage - a.percentage;
        }

        if (sort === "lowest") {
          return a.percentage - b.percentage;
        }

        if (sort === "absent") {
          return b.absent - a.absent;
        }

        return a.name.localeCompare(b.name);
      });
  }, [reports, search, filter, sort]);

  return (
    <section className="wg-ai">
      <header className="wg-ai-header">
        <div>
          <span className="wg-ai-eyebrow">
            WORKGUARD 360 / PEOPLE ANALYTICS
          </span>

          <h3>
            {isAdmin
              ? "Attendance Intelligence"
              : "My Attendance Intelligence"}
          </h3>

          <p>Monthly attendance performance and insights</p>
        </div>

        <div className="wg-ai-header-actions">
          <span className="wg-ai-month">
            ▦ {monthTitle}
          </span>

          <button
            type="button"
            className="wg-ai-excel"
            disabled={loading || reports.length === 0}
            onClick={onExportExcel}
          >
            ↓ Export Excel
          </button>

          <button
            type="button"
            className="wg-ai-pdf"
            disabled={loading || reports.length === 0}
            onClick={onExportPDF}
          >
            ↓ Export PDF
          </button>
        </div>
      </header>

      {loading ? (
        <div className="wg-ai-empty" role="status">
          Loading attendance analytics…
        </div>
      ) : (
        <>
          <div className="wg-ai-overview">
            <div className="wg-ai-metrics">
              {metrics.map((metric) => (
                <button
                  type="button"
                  key={metric.key}
                  className={`wg-ai-metric ${metric.key} ${
                    filter === metric.key ? "selected" : ""
                  }`}
                  aria-pressed={filter === metric.key}
                  onClick={() => {
                    setFilter(
                      filter === metric.key
                        ? "all"
                        : metric.key
                    );
                    setExpanded(null);
                  }}
                  onPointerMove={(event) => {
                    const rect =
                      event.currentTarget.getBoundingClientRect();

                    event.currentTarget.style.setProperty(
                      "--mx",
                      `${event.clientX - rect.left}px`
                    );

                    event.currentTarget.style.setProperty(
                      "--my",
                      `${event.clientY - rect.top}px`
                    );
                  }}
                >
                  <div className="wg-ai-metric-top">
                    <span>{metric.label}</span>

                    <span
                      className="wg-ai-metric-icon"
                      aria-hidden="true"
                    >
                      {metric.icon}
                    </span>
                  </div>

                  <strong>
                    {String(totals[metric.key]).padStart(2, "0")}
                  </strong>

                  <small>
                    {filter === metric.key
                      ? "✓ Filter active"
                      : "Recorded days"}
                  </small>
                </button>
              ))}
            </div>

            <div className="wg-ai-score">
              <div className="wg-ai-ring">
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  <circle
                    className="wg-ai-ring-track"
                    cx="60"
                    cy="60"
                    r="49"
                  />

                  <circle
                    className="wg-ai-ring-fill"
                    cx="60"
                    cy="60"
                    r="49"
                    pathLength="100"
                    strokeDasharray={`${percentage} 100`}
                    transform="rotate(-90 60 60)"
                  />
                </svg>

                <div className="wg-ai-ring-value">
                  <strong>
                    {workingDays ? `${percentage}%` : "—"}
                  </strong>
                  <small>Attendance</small>
                </div>
              </div>

              <div className="wg-ai-score-info">
                <span className="wg-ai-eyebrow">
                  MONTHLY PERFORMANCE
                </span>

                <h4>Attendance score</h4>

                <p>
                  {workingDays
                    ? `${workingDays} recorded working days`
                    : "No working days recorded"}
                </p>

                <small>
                  Half days count as 0.5. Leave excluded.
                </small>
              </div>
            </div>
          </div>

          <div className="wg-ai-distribution">
            <div className="wg-ai-distribution-heading">
              <strong>Attendance distribution</strong>
              <span>{totalRecords} total records</span>
            </div>

            <div className="wg-ai-distribution-track">
              {metrics.map((metric) => (
                <div
                  key={metric.key}
                  title={`${metric.label}: ${totals[metric.key]}`}
                  style={{
                    width: `${
                      totalRecords
                        ? (totals[metric.key] / totalRecords) * 100
                        : 0
                    }%`,
                    backgroundColor: metric.color,
                  }}
                />
              ))}
            </div>

            <div className="wg-ai-legend">
              {metrics.map((metric) => (
                <span key={metric.key}>
                  <i
                    style={{ backgroundColor: metric.color }}
                  />
                  {metric.label}
                  <b>{totals[metric.key]}</b>
                </span>
              ))}
            </div>
          </div>

          <div className="wg-ai-toolbar">
            <div>
              <h4>Employee performance</h4>
              <small>
                Showing {filteredReports.length} of{" "}
                {reports.length} employees
              </small>
            </div>

            <div className="wg-ai-controls">
              {isAdmin && (
                <>
                  <div className="wg-ai-search">
                    <span aria-hidden="true">⌕</span>

                    <input
                      type="search"
                      aria-label="Search employees"
                      placeholder="Search employee…"
                      value={search}
                      onChange={(event) =>
                        setSearch(event.target.value)
                      }
                    />
                  </div>

                  <select
                    aria-label="Sort attendance report"
                    value={sort}
                    onChange={(event) =>
                      setSort(event.target.value)
                    }
                  >
                    <option value="name">Name</option>
                    <option value="highest">
                      Highest attendance
                    </option>
                    <option value="lowest">
                      Lowest attendance
                    </option>
                    <option value="absent">
                      Most absent days
                    </option>
                  </select>
                </>
              )}

              {(filter !== "all" || search || sort !== "name") && (
                <button
                  type="button"
                  className="wg-ai-reset"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                    setSort("name");
                    setExpanded(null);
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="wg-ai-table-scroll">
            <table className="wg-ai-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Leave</th>
                  <th>Half Day</th>
                  <th>Attendance</th>
                  <th>Details</th>
                </tr>
              </thead>

              <tbody>
                {filteredReports.map((employee) => {
                  const isExpanded =
                    expanded === employee.id;

                  const employeeRecords = records
                    .filter(
                      (record) =>
                        record.employee_id === employee.id
                    )
                    .sort((a, b) =>
                      a.attendance_date.localeCompare(
                        b.attendance_date
                      )
                    );

                  const hasWorkingDays =
                    employee.present +
                      employee.absent +
                      employee.halfDay >
                    0;

                  return (
                    <EmployeeRows
                      key={employee.id}
                      employee={employee}
                      records={employeeRecords}
                      expanded={isExpanded}
                      hasWorkingDays={hasWorkingDays}
                      onToggle={() =>
                        setExpanded(
                          isExpanded ? null : employee.id
                        )
                      }
                    />
                  );
                })}

                {filteredReports.length === 0 && (
                  <tr>
                    <td colSpan={7}>
                      <div className="wg-ai-empty">
                        No employees match the current selection.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <footer className="wg-ai-footer">
            <span>
              <i /> Based on recorded attendance
            </span>

            <span>
              Exports include the full selected employee view.
            </span>
          </footer>
        </>
      )}
    </section>
  );
}

function EmployeeRows({
  employee,
  records,
  expanded,
  hasWorkingDays,
  onToggle,
}: {
  employee: EmployeeReport;
  records: AttendanceRecord[];
  expanded: boolean;
  hasWorkingDays: boolean;
  onToggle: () => void;
}) {
  const initials = employee.name
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => name.charAt(0))
    .join("")
    .toUpperCase();

  return (
    <>
      <tr className={expanded ? "wg-ai-row-open" : ""}>
        <td>
          <div className="wg-ai-person">
            <span className="wg-ai-avatar">
              {initials || "?"}
            </span>

            <div>
              <strong>{employee.name}</strong>
              <small>{employee.employeeCode}</small>
            </div>
          </div>
        </td>

        {metrics.map((metric) => (
          <td key={metric.key}>
            <span className={`wg-ai-count ${metric.key}`}>
              {employee[metric.key]}
            </span>
          </td>
        ))}

        <td>
          <div className="wg-ai-progress">
            <strong>
              {hasWorkingDays
                ? `${employee.percentage}%`
                : "—"}
            </strong>

            <div className="wg-ai-progress-track">
              <span
                style={{ width: `${employee.percentage}%` }}
              />
            </div>
          </div>
        </td>

        <td>
          <button
            type="button"
            className={`wg-ai-expand ${
              expanded ? "open" : ""
            }`}
            aria-expanded={expanded}
            aria-label={`${
              expanded ? "Hide" : "Show"
            } attendance details for ${employee.name}`}
            onClick={onToggle}
          >
            {expanded ? "−" : "+"}
          </button>
        </td>
      </tr>

      {expanded && (
        <tr className="wg-ai-detail-row">
          <td colSpan={7}>
            <div className="wg-ai-details">
              <h4>Daily attendance · {employee.name}</h4>

              {records.length === 0 ? (
                <p>No attendance recorded for this month.</p>
              ) : (
                <div className="wg-ai-detail-list">
                  {records.map((record) => (
                    <div
                      className="wg-ai-day-record"
                      key={record.id}
                    >
                      <strong>
                        {new Date(
                          `${record.attendance_date.slice(
                            0,
                            10
                          )}T12:00:00`
                        ).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                        })}
                      </strong>

                      <span
                        className={`wg-ai-count ${
                          record.status === "half_day"
                            ? "halfDay"
                            : record.status
                        }`}
                      >
                        {statusLabels[record.status]}
                      </span>

                      <span>
                        <small>Check-in</small>
                        {formatTime(record.check_in)}
                      </span>

                      <span>
                        <small>Check-out</small>
                        {formatTime(record.check_out)}
                      </span>

                      <span className="wg-ai-note">
                        {record.notes || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
