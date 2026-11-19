
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Employee } from "../types/employee";
import { authHeaders } from "../utils/auth";

const API_URL = "http://localhost:4000/api/auth/users";

interface UserAccount {
  id: string;
  employee_id: string;
  username: string;
  role: "employee";
  is_active: boolean;
  created_at: string;
}

interface Props {
  employees: Employee[];
}

export default function UserAccountManager({ employees }: Props) {
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [employeeId, setEmployeeId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [resetAccountId, setResetAccountId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(API_URL, {
        headers: authHeaders(),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to load accounts.");
      }

      setAccounts(data.users ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load accounts."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAccounts();
  }, [fetchAccounts]);

  const employeesWithoutAccounts = useMemo(() => {
    const linkedEmployeeIds = new Set(
      accounts.map((account) => account.employee_id)
    );

    return employees.filter(
      (employee) => !linkedEmployeeIds.has(employee.id)
    );
  }, [employees, accounts]);

  function getEmployeeName(id: string) {
    const employee = employees.find((item) => item.id === id);

    if (!employee) return "Employee not found";

    return `${employee.first_name} ${employee.last_name ?? ""}`.trim();
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!employeeId || !username.trim() || password.length < 12) {
      setError("Select an employee and enter a username and password of at least 12 characters.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: authHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          employeeId,
          username: username.trim(),
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Account creation failed.");
      }

      setSuccess("Employee login account created successfully!");
      setEmployeeId("");
      setUsername("");
      setPassword("");

      await fetchAccounts();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Account creation failed."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(account: UserAccount) {
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `${API_URL}/${account.id}/status`,
        {
          method: "PATCH",
          headers: authHeaders({
            "Content-Type": "application/json",
          }),
          body: JSON.stringify({
            isActive: !account.is_active,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to update account.");
      }

      setSuccess(data.message || "Account status updated.");
      await fetchAccounts();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update account."
      );
    }
  }

  async function handleResetPassword(
    event: React.FormEvent<HTMLFormElement>,
    account: UserAccount
  ) {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (resetPassword.length < 12) {
      setError("New password must contain at least 12 characters.");
      return;
    }

    setResetting(true);

    try {
      const response = await fetch(
        `${API_URL}/${account.id}/reset-password`,
        {
          method: "PATCH",
          headers: authHeaders({
            "Content-Type": "application/json",
          }),
          body: JSON.stringify({
            newPassword: resetPassword,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Password reset failed.");
      }

      setSuccess(`Password reset successfully for ${account.username}.`);
      setResetAccountId(null);
      setResetPassword("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Password reset failed."
      );
    } finally {
      setResetting(false);
    }
  }

  return (
    <section className="employee-section">
      <div className="section-heading">
        <div>
          <h2>Employee Login Accounts</h2>
          <p>Create and manage employee access to WorkGuard 360.</p>
        </div>
      </div>

      {error && <p className="error-message">{error}</p>}
      {success && <p className="success-message">{success}</p>}

      <form onSubmit={handleCreate}>
        <h3>Create Employee Account</h3>

        <div className="employee-form-grid">
          <div>
            <label htmlFor="account-employee">Select Employee</label>
            <select
              id="account-employee"
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              required
            >
              <option value="">Choose an employee</option>
              {employeesWithoutAccounts.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.employee_code} - {employee.first_name}{" "}
                  {employee.last_name ?? ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="account-username">Username</label>
            <input
              id="account-username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Enter username"
              autoComplete="off"
              required
            />
          </div>

          <div>
            <label htmlFor="account-password">Temporary Password</label>
            <input
              id="account-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Minimum 12 characters"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </div>
        </div>

        <button
          type="submit"
          className="add-employee-button"
          disabled={saving || employeesWithoutAccounts.length === 0}
        >
          {saving ? "Creating..." : "Create Login Account"}
        </button>

        {employeesWithoutAccounts.length === 0 && (
          <p className="info-message">
            All available employees already have login accounts.
          </p>
        )}
      </form>

      <div style={{ marginTop: "28px" }}>
        <h3>Existing Login Accounts</h3>

        {loading ? (
          <p className="info-message">Loading accounts...</p>
        ) : accounts.length === 0 ? (
          <p className="info-message">
            No employee login accounts have been created yet.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="employee-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Username</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td>{getEmployeeName(account.employee_id)}</td>
                    <td>{account.username}</td>
                    <td>
                      {account.is_active ? "Active" : "Inactive"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="add-employee-button"
                        onClick={() => void handleStatusChange(account)}
                      >
                        {account.is_active ? "Deactivate" : "Activate"}
                      </button>

                      <button
                        type="button"
                        className="add-employee-button"
                        style={{ marginLeft: "8px" }}
                        onClick={() => {
                          setResetAccountId(
                            resetAccountId === account.id
                              ? null
                              : account.id
                          );
                          setResetPassword("");
                          setError("");
                        }}
                      >
                        Reset Password
                      </button>

                      {resetAccountId === account.id && (
                        <form
                          onSubmit={(event) =>
                            void handleResetPassword(event, account)
                          }
                          style={{ marginTop: "12px", minWidth: "190px" }}
                        >
                          <input
                            type="password"
                            value={resetPassword}
                            onChange={(event) =>
                              setResetPassword(event.target.value)
                            }
                            placeholder="New password (12+ characters)"
                            minLength={12}
                            autoComplete="new-password"
                            required
                          />

                          <button
                            type="submit"
                            className="add-employee-button"
                            disabled={resetting}
                            style={{ marginTop: "8px" }}
                          >
                            {resetting ? "Resetting..." : "Confirm Reset"}
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
