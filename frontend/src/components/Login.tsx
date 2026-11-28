import {
  useState,
  useRef,
  type FormEvent,
  type PointerEvent,
} from "react";
import "./Login.css";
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
  | "eyeOff";

const API_URL = "http://localhost:4000/api/auth/login";

const modules = [
  {
    icon: "people" as const,
    position: "top",
    title: "People management",
    description: "Your people, connected in one workspace.",
  },
  {
    icon: "production" as const,
    position: "right",
    title: "Production intelligence",
    description: "Connect every stage of your operations.",
  },
  {
    icon: "clock" as const,
    position: "bottom",
    title: "Attendance intelligence",
    description: "Your time, attendance and daily progress.",
  },
  {
    icon: "spark" as const,
    position: "left",
    title: "Workplace excellence",
    description: "Build a more organized and efficient workplace.",
  },
];

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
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

function CrystalShield() {
  return (
    <svg viewBox="0 0 160 174" aria-hidden="true">
      <defs>
        <linearGradient
          id="wgShieldBlue"
          x1="0"
          y1="0"
          x2="1"
          y2="1"
        >
          <stop offset="0" stopColor="#c4eaff" />
          <stop offset=".35" stopColor="#459aff" />
          <stop offset="1" stopColor="#1238cf" />
        </linearGradient>

        <linearGradient
          id="wgShieldGlass"
          x1="0"
          y1="0"
          x2="1"
          y2="1"
        >
          <stop
            offset="0"
            stopColor="#ffffff"
            stopOpacity=".6"
          />

          <stop
            offset="1"
            stopColor="#ffffff"
            stopOpacity=".03"
          />
        </linearGradient>
      </defs>

      <path
        d="M80 8 145 34 137 98Q125 139 80 165 35 139 23 98L15 34Z"
        fill="#8aacee"
        transform="translate(0 5)"
      />

      <path
        d="M80 8 145 34 137 98Q125 139 80 165 35 139 23 98L15 34Z"
        fill="url(#wgShieldBlue)"
        stroke="white"
        strokeWidth="3"
      />

      <path
        d="M80 23 129 44 123 95Q111 126 80 148 49 126 37 95L31 44Z"
        fill="url(#wgShieldGlass)"
        stroke="#c9e8ff"
        strokeWidth="1.5"
      />

      <path
        d="m51 83 19 19 39-46"
        fill="none"
        stroke="white"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Login({ onLogin }: LoginProps) {
  const [role, setRole] =
    useState<LoginRole>("employee");

  const [screen, setScreen] =
    useState<Screen>("login");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  const [capsLock, setCapsLock] =
    useState(false);

  const [selectedModule, setSelectedModule] =
    useState<number | null>(null);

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

  function trackPointer(
    event: PointerEvent<HTMLElement>,
    tilt = 0
  ) {
    if (event.pointerType !== "mouse") return;

    if (
      window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches
    ) {
      return;
    }

    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();

    const x =
      (event.clientX - rect.left) / rect.width;

    const y =
      (event.clientY - rect.top) / rect.height;

    element.style.setProperty(
      "--pointer-x",
      `${x * 100}%`
    );

    element.style.setProperty(
      "--pointer-y",
      `${y * 100}%`
    );

    if (tilt) {
      element.style.setProperty(
        "--rotate-x",
        `${(0.5 - y) * tilt}deg`
      );

      element.style.setProperty(
        "--rotate-y",
        `${(x - 0.5) * tilt}deg`
      );
    }
  }

  function resetPointer(
    event: PointerEvent<HTMLElement>
  ) {
    event.currentTarget.style.setProperty(
      "--rotate-x",
      "0deg"
    );

    event.currentTarget.style.setProperty(
      "--rotate-y",
      "0deg"
    );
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

  const activeModule =
    selectedModule === null
      ? null
      : modules[selectedModule];

  return (
    <main
      className={`wgn-page ${
        isAdmin ? "wgn-admin" : "wgn-employee"
      }`}
      onPointerMove={(event) =>
        trackPointer(event)
      }
    >
      {/* Background */}

      <div
        className="wgn-background"
        aria-hidden="true"
      >
        <div className="wgn-aura wgn-aura-one" />

        <div className="wgn-aura wgn-aura-two" />

        <div className="wgn-grid-pattern" />
      </div>

      {/* WorkGuard Header */}

      <header className="wgn-header">
        <div className="wgn-brand">
          <div className="wgn-brand-logo">
            <Icon name="shield" />
          </div>

          <div>
            <div className="wgn-brand-name">
              WorkGuard <span>360</span>
            </div>

            <small>
              ENTERPRISE OPERATING SYSTEM
            </small>
          </div>
        </div>

        <div className="wgn-portal-status">
          <span />
          IDENTITY PORTAL
        </div>
      </header>

      {/* Main Login Layout */}

      <div className="wgn-layout">
        <section className="wgn-experience">

          {/* Company Branding */}

  {/* Company Branding */}

<div className="wgn-company-brand">
  <img
    src={companyLogo}
    alt="New Line Printers"
    className="wgn-company-logo"
    draggable={false}
    loading="eager"
  />
</div>

          {/* Interactive Crystal Shield */}

          <div
            className="wgn-scene"
            onPointerMove={(event) =>
              trackPointer(event, 18)
            }
            onPointerLeave={resetPointer}
          >
            <div className="wgn-orbit wgn-orbit-outer" />

            <div className="wgn-orbit wgn-orbit-middle" />

            <div className="wgn-orbit wgn-orbit-inner" />

            <div className="wgn-orbit wgn-orbit-core" />

            <div className="wgn-platform" />

            <div className="wgn-shield">
              <CrystalShield />
            </div>

            {modules.map((module, index) => (
              <button
                type="button"
                key={module.icon}
                className={`wgn-satellite wgn-${module.position} ${
                  selectedModule === index
                    ? "selected"
                    : ""
                }`}
                aria-label={module.title}
                aria-pressed={
                  selectedModule === index
                }
                title={module.title}
                onClick={() =>
                  setSelectedModule(index)
                }
              >
                <Icon name={module.icon} />
              </button>
            ))}
          </div>

          {/* Module Information */}

          <div
            className="wgn-module-info"
            aria-live="polite"
          >
            <div className="wgn-module-icon">
              <Icon
                name={
                  activeModule?.icon || "spark"
                }
              />
            </div>

            <div>
              <strong>
                {activeModule?.title ||
                  "One intelligent workspace"}
              </strong>

              <p>
                {activeModule?.description ||
                  "Select an orbital icon to explore."}
              </p>
            </div>
          </div>
        </section>

        {/* Crystal Login Card */}

        <section
          className="wgn-card"
          onPointerMove={(event) =>
            trackPointer(event)
          }
          onPointerLeave={resetPointer}
        >
          {/* Role Selection */}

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

          {/* Identity Symbol */}

         <div className="wgn-nlp-symbol">
  <svg
    viewBox="0 0 240 240"
    role="img"
    aria-label="New Line Printers"
  >
    <circle
      cx="120"
      cy="120"
      r="116"
      fill="#ED101B"
    />

    <path
      d="M59 151 V72
         Q59 57 75 57
         H133
         Q149 57 149 72
         V151"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="14"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    <path
      d="M104 88 V163
         Q104 181 122 181
         H184"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="14"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
</div>

          {screen === "login" ? (
            <>
              {/* Login Heading */}

              <div
                className="wgn-heading"
                key={role}
              >
                <div className="wgn-access-label">
                  {isAdmin
                    ? "ADMINISTRATOR ACCESS"
                    : "EMPLOYEE ACCESS"}
                </div>

                <h2>
                  {isAdmin
                    ? "Command center."
                    : "Welcome back."}
                </h2>

                <p>
                  {isAdmin
                    ? "Manage your connected enterprise."
                    : "Your personal workspace awaits."}
                </p>
              </div>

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
                    placeholder=" "
                    autoComplete="username"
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
                    placeholder=" "
                    autoComplete="current-password"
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
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      changeRole(
                        isAdmin
                          ? "employee"
                          : "admin"
                      )
                    }
                  >
                    {isAdmin
                      ? "Login as Employee"
                      : "Login as Admin"}
                  </button>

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
                      : isAdmin
                        ? "Enter admin console"
                        : "Enter workspace"}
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

      {/* Bottom footer permanently removed */}
    </main>
  );
}

export default Login;