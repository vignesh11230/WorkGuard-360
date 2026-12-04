
import type { CSSProperties } from "react";
import type { Employee } from "../types/employee";

interface EmployeeSummaryProps {
  employees: Employee[];
}

function EmployeeSummary({ employees }: EmployeeSummaryProps) {
  const total = employees.length;

  const statuses = [
    {
      label: "Active",
      count: employees.filter(
        (employee) => employee.employment_status === "active"
      ).length,
      color: "#16a36a",
    },
    {
      label: "On leave",
      count: employees.filter(
        (employee) => employee.employment_status === "on_leave"
      ).length,
      color: "#d99a32",
    },
    {
      label: "Inactive",
      count: employees.filter(
        (employee) => employee.employment_status === "inactive"
      ).length,
      color: "#8993a4",
    },
  ];

  const getPercentage = (count: number) =>
    total > 0 ? Math.round((count / total) * 100) : 0;

  const barStyle = (percentage: number, color: string): CSSProperties => ({
    width: `${percentage}%`,
    height: "100%",
    backgroundColor: color,
    transition: "width 300ms ease",
  });

  return (
    <section
      style={{
        padding: "20px 22px",
        border: "1px solid #e5eaf2",
        borderRadius: "12px",
        background: "#ffffff",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "18px",
          gap: "12px",
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              color: "#172b4d",
              fontSize: "15px",
              fontWeight: 650,
            }}
          >
            Workforce distribution
          </h3>
          <p
            style={{
              margin: "5px 0 0",
              color: "#8492a6",
              fontSize: "12px",
            }}
          >
            Employee status breakdown
          </p>
        </div>

        <span
          style={{
            color: "#64748b",
            fontSize: "12px",
            fontWeight: 600,
          }}
        >
          {total > 0 ? "100% of workforce" : "No employee data"}
        </span>
      </div>

      <div
        role="img"
        aria-label={statuses
          .map(
            (status) =>
              `${status.label}: ${getPercentage(status.count)} percent`
          )
          .join(", ")}
        style={{
          display: "flex",
          width: "100%",
          height: "12px",
          overflow: "hidden",
          borderRadius: "20px",
          background: "#edf1f6",
          gap: "3px",
        }}
      >
        {statuses.map((status) => (
          <div
            key={status.label}
            style={barStyle(getPercentage(status.count), status.color)}
          />
        ))}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
          gap: "16px",
          marginTop: "18px",
        }}
      >
        {statuses.map((status) => (
          <div
            key={status.label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "9px",
            }}
          >
            <span
              style={{
                width: "9px",
                height: "9px",
                flexShrink: 0,
                borderRadius: "50%",
                background: status.color,
              }}
            />

            <span style={{ color: "#64748b", fontSize: "12px" }}>
              {status.label}
            </span>

            <strong
              style={{
                marginLeft: "auto",
                color: "#172b4d",
                fontSize: "13px",
              }}
            >
              {getPercentage(status.count)}%
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

export default EmployeeSummary;
