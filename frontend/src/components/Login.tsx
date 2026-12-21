import {
  useState,
  useRef,
  type FormEvent,
} from "react";
import "./Login.css";
import loginBackground from "../assets/nlp-login-background.webp";
import companyLogo from "../assets/new-line-printers.png";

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

type IconName =
  | "shield"
  | "people"
  | "production"
  | "clock"
  | "spark"
  | "lock"
  | "eye"
  | "eyeOff" | "planning" | "dispatch" | "reports" | "layers";

const API_URL = "/api/auth/login";

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    planning: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18m-13 5 3 3 5-5"/></>,
    dispatch: <><path d="M2 4h13v13H2zM15 9h4l3 4v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    reports: <><path d="M3 21h18M5 18v-5h3v5m3 0V9h3v9m3 0V4h3v14M3 9l6-5 5 1 6-4"/></>,
    layers: <><path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/></>,
    shield: (
      <>
        <path d="M12 3 21 7v5c0 5-9 10-9 10S3 17 3 12V7z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),

    people: (
      <>
        <circle cx="12" cy="7" r="4" />
        <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
      </>
    ),

    production: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
      </>
    ),

    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 6v6l4 3" />
      </>
    ),

    spark: (
      <path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
    ),

    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="3" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
      </>
    ),

    eye: (
      <>
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),

    eyeOff: (
      <>
        <path d="m3 3 18 18M10 5c7-1 12 7 12 7a17 17 0 0 1-3 4M6 6a20 20 0 0 0-4 6s4 7 10 7c2 0 4-1 5-2" />
      </>
    ),
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function Login({ onLogin }: LoginProps) {
  const [role, setRole] =
    useState<LoginRole>("employee");

  const [screen, setScreen] =
    useState<Screen>("login");

  const [credentialsUnlocked, setCredentialsUnlocked] = useState(false);
  const [username, setUsername] = useState("");
  const [rememberUsername, setRememberUsername] = useState(false);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  const [capsLock, setCapsLock] =
    useState(false);


  const requestLock = useRef(false);

  function changeRole(nextRole: LoginRole) {
    if (requestLock.current || nextRole === role) {
      return;
    }

    setRole(nextRole);
    setScreen("login");
    setPassword("");
    setError("");
    setShowPassword(false);
    setCapsLock(false);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (requestLock.current) return;

    setError("");

    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }

    requestLock.current = true;
    setLoading(true);

    try {
      const response = await fetch(API_URL, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          username: username.trim(),
          password,
          expectedRole: role,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Login failed."
        );
      }

      if (!data.token || !data.user) {
        throw new Error(
          "Invalid login response from server."
        );
      }

      try {
        if (rememberUsername) localStorage.setItem("wgn.rememberedUsername", username.trim());
        else localStorage.removeItem("wgn.rememberedUsername");
      } catch { /* storage may be unavailable */ }
      onLogin(
        data.token,
        data.user as LoggedInUser
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to the server."
      );
    } finally {
      requestLock.current = false;
      setLoading(false);
    }
  }

  const isAdmin = role === "admin";

  return (
    <main className="wgn-page" style={{ backgroundImage: `url(${loginBackground})` }}>
      <div className="wgn-layout">
        <section className="wgn-experience wgn-brand-motion">
          <div className="wgn-brand-lockup">
            <img src={companyLogo} alt="New Line Printers — Packaging Solution for Home Textiles" className="wgn-company-logo wgn-brand-base" />
            <img src={companyLogo} alt="" aria-hidden="true" className="wgn-brand-layer wgn-brand-words" />
            <img src={companyLogo} alt="" aria-hidden="true" className="wgn-brand-layer wgn-brand-emblem" />
            <img src={companyLogo} alt="" aria-hidden="true" className="wgn-brand-layer wgn-brand-tagline" />
            <svg className="nlp-spark-v2" viewBox="0 0 780 260" aria-hidden="true">
              {([['spark-tail', 12], ['spark-mid', 9], ['spark-head', 5]] as const).map(([name, width]) => (
                <path key={name} className={name} strokeWidth={width} pathLength={1000}
                  d="M 25 220 C -45 180, 15 125, 150 125 S 300 145, 300 80 C 300 -30, 480 -30, 480 80 S 650 115, 750 145 C 850 210, 630 275, 390 265 S 80 250, 25 220 C 0 195, 420 300, 765 234" />
              ))}
              <circle className="spark-stop" cx="765" cy="234" r="3.5" fill="#df000b" />
            </svg>
          </div>
        </section>
        <section className="wgn-card">
          <div
            className={`wgn-role-switch ${
              isAdmin ? "admin" : ""
            }`}
            aria-label="Choose login role"
          >
            <div className="wgn-role-indicator" />

            <button
              type="button"
              aria-pressed={!isAdmin}
              className={
                !isAdmin ? "active" : ""
              }
              disabled={loading}
              onClick={() =>
                changeRole("employee")
              }
            >
              <Icon name="people" />
              Employee
            </button>

            <button
              type="button"
              aria-pressed={isAdmin}
              className={
                isAdmin ? "active" : ""
              }
              disabled={loading}
              onClick={() =>
                changeRole("admin")
              }
            >
              <Icon name="shield" />
              Administrator
            </button>
          </div>

          {screen === "login" ? (
            <>
              {/* Login Form */}

              <form
                className="wgn-form"
                onSubmit={handleSubmit}
                aria-busy={loading}
              >
                {/* Username */}

                <div className="wgn-field">
                  <div className="wgn-field-icon">
                    <Icon name="people" />
                  </div>

                  <input
                    id="username"
                    name="username"
                    type="text"
                    value={username}
                    placeholder="Enter username"
                    autoComplete="username"
                    readOnly={!credentialsUnlocked}
                    onFocus={(event) => {
                      event.currentTarget.removeAttribute("readonly");
                      if (!credentialsUnlocked && !username) {
                        try { const saved = localStorage.getItem("wgn.rememberedUsername"); if (saved) { setUsername(saved); setRememberUsername(true); } } catch { /* storage unavailable */ }
                      }
                      setCredentialsUnlocked(true);
                    }}
                    disabled={loading}
                    required
                    onChange={(event) => {
                      setUsername(
                        event.target.value
                      );

                      setError("");
                    }}
                  />

                  <label htmlFor="username">
                    Username
                  </label>
                </div>

                {/* Password */}

                <div className="wgn-field">
                  <div className="wgn-field-icon">
                    <Icon name="lock" />
                  </div>

                  <input
                    id="password"
                    name="password"
                    type={
                      showPassword
                        ? "text"
                        : "password"
                    }
                    value={password}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    readOnly={!credentialsUnlocked}
                    onFocus={(event) => {
                      event.currentTarget.removeAttribute("readonly");
                      setCredentialsUnlocked(true);
                    }}
                    disabled={loading}
                    required
                    onChange={(event) => {
                      setPassword(
                        event.target.value
                      );

                      setError("");
                    }}
                    onKeyDown={(event) =>
                      setCapsLock(
                        event.getModifierState(
                          "CapsLock"
                        )
                      )
                    }
                    onKeyUp={(event) =>
                      setCapsLock(
                        event.getModifierState(
                          "CapsLock"
                        )
                      )
                    }
                    onBlur={() =>
                      setCapsLock(false)
                    }
                  />

                  <label htmlFor="password">
                    Password
                  </label>

                  <button
                    type="button"
                    className="wgn-password-toggle"
                    aria-label={
                      showPassword
                        ? "Hide password"
                        : "Show password"
                    }
                    aria-pressed={showPassword}
                    disabled={loading}
                    onClick={() =>
                      setShowPassword(
                        (value) => !value
                      )
                    }
                  >
                    <Icon
                      name={
                        showPassword
                          ? "eyeOff"
                          : "eye"
                      }
                    />
                  </button>
                </div>

                {/* Caps Lock Warning */}

                {capsLock && (
                  <div
                    className="wgn-caps"
                    role="status"
                  >
                    ⇧ Caps Lock is enabled
                  </div>
                )}

                {/* Login Links */}

                <div className="wgn-links">
                  <label className="wgn-remember" title="Remember username only; passwords are managed by your browser">
                    <input type="checkbox" checked={rememberUsername} onChange={e => setRememberUsername(e.target.checked)} disabled={loading}/>
                    Remember me
                  </label>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setError("");
                      setPassword("");
                      setShowPassword(false);
                      setScreen("forgot");
                    }}
                  >
                    Forgot password?
                  </button>
                </div>

                {/* Login Error */}

                {error && (
                  <div
                    className="wgn-error"
                    role="alert"
                  >
                    <span>!</span>
                    {error}
                  </div>
                )}

                {/* Submit Button */}

                <button
                  type="submit"
                  className={`wgn-submit ${
                    loading ? "loading" : ""
                  }`}
                  disabled={loading}
                >
                  <span>
                    {loading
                      ? "Verifying identity..."
                      : "Sign In"}
                  </span>

                  {loading ? (
                    <span className="wgn-spinner" />
                  ) : (
                    <span className="wgn-arrow">
                      →
                    </span>
                  )}
                </button>
              </form>
            </>
          ) : (
            /* Password Recovery */

            <div className="wgn-recovery">
              <div className="wgn-heading">
                <div className="wgn-access-label">
                  ACCOUNT RECOVERY
                </div>

                <h2>Forgot password?</h2>

                <p>
                  {isAdmin
                    ? "Admin"
                    : "Employee"}{" "}
                  password recovery
                </p>
              </div>

              <div className="wgn-recovery-notice">
                <Icon name="lock" />

                <strong>
                  Mobile OTP recovery is coming soon.
                </strong>

                <p>
                  Password recovery by registered
                  mobile number will be enabled
                  after the MSG91 SMS service is
                  configured. No OTP has been sent.
                </p>
              </div>

              <button
                type="button"
                className="wgn-submit"
                onClick={() => {
                  setScreen("login");
                  setError("");
                }}
              >
                <span>Back to login</span>

                <span className="wgn-arrow">
                  →
                </span>
              </button>
            </div>
          )}

          {/* Security Information */}

          <div className="wgn-security">
            <Icon name="shield" />
            Authorized personnel only
          </div>
        </section>
      </div>
    </main>
  );
}
export default Login;
