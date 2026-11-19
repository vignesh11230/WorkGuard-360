import { useCallback, useEffect, useMemo, useState } from "react";
import type { LoggedInUser } from "./Login";
import { authHeaders } from "../utils/auth";

interface LeaveBalance {
  id: string;
  employee_id: string;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  leave_year: number;
  leave_type: "casual" | "sick" | "earned" | "other";
  total_days: number;
  used_days: number;
  remaining_days: number;
}

interface LeaveBalanceResponse {
  success: boolean;
  year: number;
  balances: LeaveBalance[];
}

interface LeaveBalanceDashboardProps {
  user: LoggedInUser;
}

const API_URL = "http://localhost:4000/api/leave-balances";

const leaveTypes = [
  { key: "casual", label: "Casual Leave", color: "#60a5fa" },
  { key: "sick", label: "Sick Leave", color: "#fbbf24" },
  { key: "earned", label: "Earned Leave", color: "#4ade80" },
  { key: "other", label: "Other Leave", color: "#c084fc" },
] as const;

function LeaveBalanceDashboard({ user }: LeaveBalanceDashboardProps) {
  const isAdmin = user.role === "admin";

  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [selectedEmployee, setSelectedEmployee] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchBalances = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}?year=${year}`,
        { headers: authHeaders() }
      );

      const data: LeaveBalanceResponse & { message?: string } =
        await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load leave balances.");
      }

      setBalances(data.balances ?? []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void fetchBalances();
  }, [fetchBalances]);

  const employees = useMemo(() => {
    const unique = new Map<string, LeaveBalance>();

    balances.forEach((balance) => {
      if (!unique.has(balance.employee_id)) {
        unique.set(balance.employee_id, balance);
      }
    });

    return Array.from(unique.values());
  }, [balances]);

  const filteredBalances = useMemo(() => {
    if (!isAdmin || selectedEmployee === "All") {
      return balances;
    }

    return balances.filter(
      (balance) => balance.employee_id === selectedEmployee
    );
  }, [balances, selectedEmployee, isAdmin]);

  const summary = useMemo(() => {
    return leaveTypes.map((type) => {
      const rows = filteredBalances.filter(
        (balance) => balance.leave_type === type.key
      );

      return {
        ...type,
        total: rows.reduce(
          (sum, item) => sum + Number(item.total_days), 0
        ),
        used: rows.reduce(
          (sum, item) => sum + Number(item.used_days), 0
        ),
        remaining: rows.reduce(
          (sum, item) => sum + Number(item.remaining_days), 0
        ),
      };
    });
  }, [filteredBalances]);

  return (
    <section className="leave-balance-section">
      <div className="leave-balance-heading">
        <div>
          <h2>Leave Balance Dashboard</h2>
          <p>
            {isAdmin
              ? "Track employee leave allocations and remaining days."
              : "View your leave allocation and remaining days."}
          </p>
        </div>

        <button
          type="button"
          className="leave-balance-refresh"
          onClick={() => void fetchBalances()}
          disabled={loading}
        >
          {loading ? "Loading..." : "↻ Refresh"}
        </button>
      </div>

      <div className="leave-balance-filters">
        <div>
          <label htmlFor="leave-balance-year">Leave Year</label>
          <select
            id="leave-balance-year"
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
          >
            {[2025, 2026, 2027, 2028].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>

        {isAdmin && (
          <div>
            <label htmlFor="leave-balance-employee">Employee</label>
            <select
              id="leave-balance-employee"
              value={selectedEmployee}
              onChange={(event) => setSelectedEmployee(event.target.value)}
            >
              <option value="All">All Employees</option>
              {employees.map((employee) => (
                <option
                  key={employee.employee_id}
                  value={employee.employee_id}
                >
                  {employee.employee_code} - {employee.first_name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div className="leave-balance-error">
          {error}
          <button type="button" onClick={() => void fetchBalances()}>
            Try Again
          </button>
        </div>
      )}

      {loading ? (
        <p className="leave-balance-message">Loading leave balances...</p>
      ) : !error && filteredBalances.length === 0 ? (
        <p className="leave-balance-message">
          No leave balance records found for {year}.
        </p>
      ) : !error ? (
        <>
          <div className="leave-balance-summary">
            {summary.map((item) => (
              <div className="leave-balance-card" key={item.key}>
                <div className="leave-balance-card-top">
                  <span>{item.label}</span>
                  <span
                    className="leave-balance-indicator"
                    style={{ background: item.color }}
                  />
                </div>

                <strong>{item.remaining} days</strong>
                <p>Remaining out of {item.total} allocated days</p>

                <div className="leave-balance-progress">
                  <div
                    style={{
                      width: `${
                        item.total > 0
                          ? Math.min((item.used / item.total) * 100, 100)
                          : 0
                      }%`,
                      background: item.color,
                    }}
                  />
                </div>

                <div className="leave-balance-card-footer">
                  <span>Used: {item.used}</span>
                  <span>Remaining: {item.remaining}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="leave-balance-table-card">
            <div className="leave-balance-table-heading">
              <div>
                <h3>{isAdmin ? "Employee Leave Details" : "My Leave Details"}</h3>
                <p>Year-wise leave allocation and usage</p>
              </div>
              <span>{year}</span>
            </div>

            <div className="leave-balance-table-wrapper">
              <table className="leave-balance-table">
                <thead>
                  <tr>
                    {isAdmin && <th>Employee</th>}
                    <th>Leave Type</th>
                    <th>Allocated</th>
                    <th>Used</th>
                    <th>Remaining</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredBalances.map((item) => (
                    <tr key={item.id}>
                      {isAdmin && (
                        <td>
                          <strong>
                            {item.first_name} {item.last_name ?? ""}
                          </strong>
                          <small>{item.employee_code}</small>
                        </td>
                      )}

                      <td>
                        {leaveTypes.find(
                          (type) => type.key === item.leave_type
                        )?.label ?? item.leave_type}
                      </td>
                      <td>{Number(item.total_days)} days</td>
                      <td>{Number(item.used_days)} days</td>
                      <td>
                        <strong className="leave-remaining-value">
                          {Number(item.remaining_days)} days
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default LeaveBalanceDashboard;