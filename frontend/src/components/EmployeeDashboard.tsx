import { useEffect, useState } from "react";
import { authHeaders } from "../utils/auth";
import type { LoggedInUser } from "./Login";
import "./EmployeeDashboard.css";

type Row = {
  id: string;
  employee_id?: string;
  attendance_date?: string;
  check_in?: string | null;
  check_out?: string | null;
  break_start?: string | null;
  break_end?: string | null;
  status?: string;
  queue_type?: string;
  step_name?: string;
  product_name?: string;
  priority?: string;
  leave_type?: string;
  remaining_days?: number;
  total_days?: number;
  holiday_date?: string;
  holiday_name?: string;
};

type Props = {
  user: LoggedInUser;
  onNavigate: (page: string) => void;
  onJob: (id: string) => void;
};

const dateKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

const time = (s?: string | null) =>
  s
    ? new Date(s).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const label = (s?: string) =>
  (s || "normal").replace(/_/g, " ");

const done = (j: Row) =>
  ["completed", "skipped"].includes(j.status || "");

export default function EmployeeDashboard({
  user,
  onNavigate,
  onJob,
}: Props) {
  const [now, setNow] = useState(new Date());
  const [data, setData] = useState<Record<string, Row[]>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [queue, setQueue] = useState("assigned");
  const [leave, setLeave] = useState("casual");
  const [expanded, setExpanded] = useState("");

  const today = dateKey(now);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const employee = user.employeeId;

  /* LIVE IST CLOCK */

  const clockParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(now);

  const clockValue = (type: string) =>
    clockParts.find((part) => part.type === type)?.value || "";

  const clockHours = clockValue("hour");
  const clockMinutes = clockValue("minute");
  const clockSeconds = clockValue("second");
  const clockPeriod = clockValue("dayPeriod");

  const clockDate = now.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  /* AUTOMATIC DASHBOARD DATA UPDATES */

  useEffect(() => {
    const controller = new AbortController();
    let running = false;

    async function load() {
      if (running) return;
      running = true;

      const specs = [
        ["attendance", `attendance?month=${month}`, "attendance"],
        ["breaks", `attendance/breaks?date=${today}`, "breaks"],
        ["jobs", "production/my-tasks", "tasks"],
        ["leaves", "leaves", "leaves"],
        ["holidays", "holidays", "holidays"],
      ];

      if (employee) {
        specs.push([
          "balances",
          `leave-balances?year=${year}&employee_id=${encodeURIComponent(
            employee
          )}`,
          "balances",
        ]);
      }

      const results = await Promise.all(
        specs.map(async ([key, path, field]) => {
          try {
            const response = await fetch(
              "http://localhost:4000/api/" + path,
              {
                headers: authHeaders(),
                signal: controller.signal,
              }
            );

            const result = await response.json();

            if (
              !response.ok ||
              result.success === false ||
              !Array.isArray(result[field])
            ) {
              throw Error(key);
            }

            return {
              key,
              rows: result[field] as Row[],
            };
          } catch {
            return {
              key,
              rows: undefined,
            };
          }
        })
      );

      if (!controller.signal.aborted) {
        const next: Record<string, Row[]> = {};

        results.forEach((result) => {
          if (result.rows) {
            next[result.key] = result.rows;
          }
        });

        setData(next);

        setErrors(
          results
            .filter((result) => !result.rows)
            .map((result) => result.key)
        );
      }

      running = false;
    }

    void load();

    const timer = window.setInterval(load, 15000);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [employee, month, today, year]);

  /* ATTENDANCE */

  const own = (key: string) =>
    data[key]?.filter(
      (row) =>
        row.employee_id === employee && Boolean(employee)
    );

  const record = own("attendance")?.find(
    (row) => row.attendance_date?.slice(0, 10) === today
  );

  const breaks = own("breaks");

  const start = record?.check_in
    ? Date.parse(record.check_in)
    : 0;

  const end = record?.check_out
    ? Date.parse(record.check_out)
    : now.getTime();

  const intervals = (breaks || [])
    .filter((b) => b.break_start)
    .map((b) => [
      Math.max(start, Date.parse(b.break_start!)),
      Math.min(
        end,
        b.break_end ? Date.parse(b.break_end) : end
      ),
    ])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);

  let deducted = 0;
  let last = start;

  for (const [a, b] of intervals) {
    deducted += Math.max(0, b - Math.max(a, last));
    last = Math.max(last, b);
  }

  const seconds =
    start && breaks
      ? Math.max(
          0,
          Math.floor((end - start - deducted) / 1000)
        )
      : 0;

  const duration = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");

  /* PRODUCTION */

  const jobs = data.jobs || [];

  const groups = {
    available: jobs.filter(
      (j) =>
        j.queue_type === "department_queue" &&
        j.status === "ready"
    ),

    assigned: jobs.filter(
      (j) =>
        j.queue_type === "assigned" && !done(j)
    ),

    completed: jobs.filter(
      (j) =>
        j.queue_type === "assigned" && done(j)
    ),
  };

  const completed = groups.completed.filter(
    (j) => j.status === "completed"
  ).length;

  const total =
    groups.assigned.length + groups.completed.length;

  const percent = total
    ? Math.round((completed / total) * 100)
    : 0;

  /* LEAVE AND HOLIDAYS */

  const balances = own("balances");

  const balance = balances?.find(
    (b) => b.leave_type === leave
  );

  const upcoming = data.holidays
    ?.filter(
      (h) => (h.holiday_date || "").slice(0, 10) >= today
    )
    .sort((a, b) =>
      (a.holiday_date || "").localeCompare(
        b.holiday_date || ""
      )
    );

  const pending = own("leaves")?.filter(
    (l) => l.status === "pending"
  ).length;

  const count = (key: string, n: number) =>
    data[key] ? n : "—";

  const ring = (
    value: number,
    main: string,
    sub: string
  ) => (
    <div
      className="wgc-ring"
      style={{
        background: `conic-gradient(
          #0758ff ${Math.max(0, Math.min(100, value))}%,
          #dce6fa 0
        )`,
      }}
    >
      <div>
        <strong>{main}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );

  const expand = (id: string) =>
    setExpanded((current) =>
      current === id ? "" : id
    );

  return (
    <div className="wgc">

      {/* DASHBOARD HEADER */}

      <header className="wgc-hero">
        <div>
          <small>
            WORKGUARD 360 / CRYSTAL WORKSPACE
          </small>

          <h2>Welcome, {user.username}</h2>

          <p>Your work. Your progress. Your day.</p>
        </div>

        {/* PREMIUM LIVE CLOCK */}

        <div
          className="wgc-clock"
          role="timer"
          aria-label="Indian Standard Time"
        >
          <div className="wgc-clock-status">
            <span
              className="wgc-clock-live-dot"
              aria-hidden="true"
            />
            <span>LIVE</span>
            <span className="wgc-clock-divider">·</span>
            <span>IST</span>
          </div>

          <div className="wgc-clock-display">
            <span className="wgc-clock-main">
              {clockHours}
              <span className="wgc-clock-colon">:</span>
              {clockMinutes}
            </span>

            <span className="wgc-clock-secondary">
              <span className="wgc-clock-period">
                {clockPeriod}
              </span>

              <span className="wgc-clock-seconds">
                {clockSeconds}
              </span>
            </span>
          </div>

          <div className="wgc-clock-line" />

          <div className="wgc-clock-date">
            {clockDate}
          </div>

          <div className="wgc-clock-zone">
            INDIAN STANDARD TIME
          </div>
        </div>
      </header>

      {errors.length > 0 && (
        <p role="alert" className="wgc-error">
          Unable to load: {errors.join(", ")}.
          Retrying automatically.
        </p>
      )}

      <div className="wgc-grid">

        {/* ATTENDANCE CARD */}

        <section
          className={
            "wgc-glass " +
            (expanded === "attendance" ? "wgc-wide" : "")
          }
        >
          <div className="wgc-head">
            <h3>◷ Attendance</h3>

            <button
              onClick={() => expand("attendance")}
              aria-label="Toggle attendance details"
            >
              {expanded === "attendance" ? "−" : "⤢"}
            </button>
          </div>

          <small>
            {!data.attendance
              ? "Unavailable / loading"
              : record?.check_out
              ? "Checked out"
              : record?.check_in
              ? "Checked in"
              : record?.status
              ? label(record.status)
              : "No record today"}
          </small>

          <div className="wgc-time">
            {record?.check_in && breaks ? duration : "—"}
          </div>

          <small>Estimated net working time</small>

          <div className="wgc-pair">
            <span>
              Check in
              <b>{time(record?.check_in)}</b>
            </span>

            <span>
              Check out
              <b>{time(record?.check_out)}</b>
            </span>
          </div>

          {expanded === "attendance" && (
            <p>
              Recorded break time:{" "}
              {breaks
                ? Math.round(deducted / 60000) + " min"
                : "Unavailable"}
            </p>
          )}

          <button
            className="wgc-action"
            onClick={() => onNavigate("attendance")}
          >
            Open attendance →
          </button>
        </section>

        {/* PRODUCTION CARD */}

        <section
          className={
            "wgc-glass " +
            (expanded === "production" ? "wgc-wide" : "")
          }
        >
          <div className="wgc-head">
            <h3>◈ Production progress</h3>

            <button
              onClick={() => expand("production")}
              aria-label="Toggle production details"
            >
              {expanded === "production" ? "−" : "⤢"}
            </button>
          </div>

          {ring(
            percent,
            data.jobs && total ? percent + "%" : "—",
            "Completed"
          )}

          <small>
            {data.jobs
              ? `${completed} of ${total} assigned records`
              : "Loading / unavailable"}
          </small>

          <div className="wgc-tabs">
            {(Object.keys(groups) as (keyof typeof groups)[]).map(
              (k) => (
                <button
                  key={k}
                  aria-pressed={queue === k}
                  onClick={() => setQueue(k)}
                >
                  {label(k)}{" "}
                  <b>{count("jobs", groups[k].length)}</b>
                </button>
              )
            )}
          </div>

          {expanded === "production" && (
            <p>
              Skipped records are included in the
              denominator, not counted as completed.
            </p>
          )}
        </section>

        {/* LEAVE CARD */}

        <section className="wgc-glass">
          <h3>▤ Leave intelligence</h3>

          {ring(
            balance && Number(balance.total_days) > 0
              ? (Number(balance.remaining_days) /
                  Number(balance.total_days)) *
                  100
              : 0,
            balance ? String(balance.remaining_days) : "—",
            "Days remaining"
          )}

          <div className="wgc-tabs">
            {["casual", "sick", "earned", "other"].map(
              (k) => (
                <button
                  key={k}
                  aria-pressed={leave === k}
                  onClick={() => setLeave(k)}
                >
                  {k}
                </button>
              )
            )}
          </div>

          <p>{pending ?? "—"} pending requests</p>

          <button
            className="wgc-action"
            onClick={() => onNavigate("leave")}
          >
            Open PTO →
          </button>
        </section>

        {/* PRODUCTION JOB LIST */}

        <section className="wgc-glass wgc-wide">
          <div className="wgc-head">
            <h3>{label(queue)} jobs</h3>

            <button
              onClick={() => onNavigate("my-production")}
            >
              All jobs →
            </button>
          </div>

          {!data.jobs ? (
            <p>Loading / unavailable</p>
          ) : !groups[queue as keyof typeof groups].length ? (
            <p>No jobs in this queue.</p>
          ) : (
            [...groups[queue as keyof typeof groups]]
              .sort(
                (a, b) =>
                  ({
                    urgent: 0,
                    high: 1,
                  }[a.priority as "urgent" | "high"] ?? 2) -
                  ({
                    urgent: 0,
                    high: 1,
                  }[b.priority as "urgent" | "high"] ?? 2)
              )
              .slice(0, 6)
              .map((j) => (
                <button
                  className="wgc-job"
                  key={j.id}
                  onClick={() => onJob(j.id)}
                >
                  <span>
                    <b>{j.step_name}</b>
                    <small>
                      {j.product_name} · {label(j.status)}
                    </small>
                  </span>

                  <em
                    className={
                      j.priority === "urgent"
                        ? "wgc-urgent"
                        : ""
                    }
                  >
                    {label(j.priority)}
                  </em>

                  <span>→</span>
                </button>
              ))
          )}
        </section>

        {/* COMPANY CALENDAR */}

        <section className="wgc-glass">
          <h3>▣ Company calendar</h3>

          <small>Next scheduled holiday</small>

          <h2>
            {upcoming?.[0]?.holiday_name ??
              (upcoming ? "Not scheduled" : "Unavailable")}
          </h2>

          <p>
            {upcoming?.[0]?.holiday_date?.slice(0, 10)}
          </p>

          <button
            className="wgc-action"
            onClick={() => onNavigate("holidays")}
          >
            View calendar →
          </button>

          <h3>Quick access</h3>

          <div className="wgc-tabs">
            {[
              ["fiveS", "5S Policy"],
              ["profile", "Profile"],
              ["employment", "Employment"],
            ].map(([page, title]) => (
              <button
                key={page}
                onClick={() => onNavigate(page)}
              >
                {title}
              </button>
            ))}
          </div>
        </section>
      </div>

      <footer>
        Personal workspace · Automatically updated every 15 seconds
      </footer>
    </div>
  );
}