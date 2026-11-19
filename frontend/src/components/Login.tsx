import { useState, type FormEvent } from "react";
import "./Login.css";

export interface LoggedInUser {
  id: string;
  username: string;
  role: "admin" | "employee";
  employeeId: string | null;
}

interface LoginProps {
  onLogin: (token: string, user: LoggedInUser) => void;
}

type LoginRole = "employee" | "admin";
type Screen = "login" | "forgot";

const API_URL = "http://localhost:4000/api/auth/login";

function Login({ onLogin }: LoginProps) {
  const [role, setRole] = useState<LoginRole>("employee");
  const [screen, setScreen] = useState<Screen>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  function changeRole(nextRole: LoginRole) {
    setRole(nextRole);
    setScreen("login");
    setPassword("");
    setError("");
    setShowPassword(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
          expectedRole: role,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Login failed.");
      }
      if (!data.token || !data.user) {
        throw new Error("Invalid login response from server.");
      }
      onLogin(data.token, data.user as LoggedInUser);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to connect to the server."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <div className="login-logo">WG</div>
          <h1>WorkGuard 360</h1>
          <p>Employee Management System</p>
        </div>

        <div className="login-role-switch" aria-label="Choose login role">
          <button
            type="button"
            className={role === "employee" ? "active" : ""}
            onClick={() => changeRole("employee")}
          >
            Employee Login
          </button>
          <button
            type="button"
            className={role === "admin" ? "active" : ""}
            onClick={() => changeRole("admin")}
          >
            Admin Login
          </button>
        </div>

        {screen === "login" ? (
          <>
            <div className="login-heading">
              <h2>{role === "admin" ? "Administrator Login" : "Welcome Back"}</h2>
              <p>Sign in to continue to your {role} dashboard</p>
            </div>

            <form onSubmit={handleSubmit} className="login-form">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Enter your username"
                autoComplete="username"
                required
              />

              <label htmlFor="password">Password</label>
              <div className="password-field">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((previous) => !previous)}
                  className="password-toggle"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>

              <div className="login-links-row">
                {role === "employee" ? (
                  <button type="button" onClick={() => changeRole("admin")}>
                    Login as Admin
                  </button>
                ) : (
                  <button type="button" onClick={() => changeRole("employee")}>
                    Login as Employee
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setScreen("forgot");
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              {error && <p className="login-error">{error}</p>}

              <button type="submit" className="login-submit" disabled={loading}>
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </>
        ) : (
          <div className="login-heading forgot-panel">
            <h2>Forgot Password?</h2>
            <p>
              {role === "admin" ? "Admin" : "Employee"} password recovery
            </p>
            <div className="recovery-notice">
              <strong>Mobile OTP recovery is coming soon.</strong>
              <span>
                Password recovery by registered mobile number will be enabled
                after the MSG91 SMS service is configured. No OTP has been sent.
              </span>
            </div>
            <button
              type="button"
              className="login-submit"
              onClick={() => {
                setScreen("login");
                setError("");
              }}
            >
              Back to Login
            </button>
          </div>
        )}

        <p className="login-footer">
          Secure access for administrators and employees
        </p>
      </section>
    </main>
  );
}

export default Login;
