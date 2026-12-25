
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useId,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { authHeaders } from "../utils/auth";
import "./NotificationCenter.css";
import { useImportantNotifications, alertWorkspace, type ImportantNotice } from "./ImportantNotifications";

// =====================================================
// TYPES
// =====================================================

type Notice = ImportantNotice;

type Filter =
  | "All"
  | "Production"
  | "Pre-Order"
  | "HR"
  | "Unread"
  | "Priority";

type IconName =
  | "bell"
  | "check"
  | "checks"
  | "search"
  | "close"
  | "refresh"
  | "activity"
  | "bolt"
  | "user"
  | "users"
  | "clock"
  | "arrow"
  | "chevron"
  | "shield"
  | "info"
  | "clipboard"
  | "megaphone"
  | "mail"
  | "empty"
  | "alert";

const API = `http://${window.location.hostname}:4000/api/notifications`;

const FILTERS: Filter[] = [
  "All",
  "Production",
  "Pre-Order",
  "HR",
  "Unread",
  "Priority",
];

const GROUPS = [
  "Today",
  "Yesterday",
  "Earlier",
] as const;

const liveLabels: Record<string, string> = {
  available: "Available now",
  assigned: "Assigned to you",
  ready: "Ready",
  in_progress: "In progress",
  blocked: "Waiting for prerequisites",
  awaiting_approval: "Awaiting approval",
  needs_correction: "Needs correction",
  completed: "Completed",
  skipped: "Skipped",
  unavailable: "No longer available",
};

// =====================================================
// ICON SYSTEM
// No additional packages required
// =====================================================

function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const paths: Record<IconName, React.ReactNode> = {
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    checks: (
      <>
        <path d="m2 12 4 4L16 6" />
        <path d="m12 16 10-10" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M5 8a8 8 0 0 1 13-3l2 7M4 12l2 7a8 8 0 0 0 13-3" />
      </>
    ),
    activity: <path d="M2 12h5l3-8 4 16 3-8h5" />,
    bolt: <path d="m13 2-9 12h7l-1 8 10-12h-7z" />,
    user: (
      <>
        <circle cx="12" cy="7" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="7" r="3" />
        <path d="M2 21v-3a7 7 0 0 1 14 0v3M17 4a3 3 0 0 1 0 6M22 21v-3a7 7 0 0 0-4-6" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    chevron: <path d="m6 9 6 6 6-6" />,
    shield: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7h.01" />
      </>
    ),
    clipboard: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <rect x="9" y="2" width="6" height="4" rx="1" />
        <path d="M9 11h6M9 15h6" />
      </>
    ),
    megaphone: (
      <>
        <path d="M3 9v6h5l12 5V4L8 9zM8 15l2 6h4l-3-5" />
      </>
    ),
    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),
    empty: (
      <>
        <path d="M4 4l16 16M18 13V8a6 6 0 0 0-9-5M6 9c0 6-3 6-3 8h14M10 21h4" />
      </>
    ),
    alert: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6M12 17h.01" />
      </>
    ),
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

// =====================================================
// HELPERS
// =====================================================

function priorityOf(n: Notice) {
  return (n.priority || "normal").toLowerCase();
}

function isPriority(n: Notice) {
  return ["urgent", "high"].includes(priorityOf(n));
}

function getGroup(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();

  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) {
    return "Today";
  }

  if (date.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }

  return "Earlier";
}

function relativeTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown time";
  }

  const minutes = Math.max(
    0,
    Math.floor((Date.now() - date.getTime()) / 60000)
  );

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} hr ago`;

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year:
      date.getFullYear() !== new Date().getFullYear()
        ? "numeric"
        : undefined,
  });
}

function isPreOrder(n: Notice) {
  return n.source === "general" && n.notification_type === "pre_order";
}

function noticeCategory(n: Notice) {
  return isPreOrder(n) ? "Pre-Order" : n.source === "production" ? "Production" : "HR";
}

function getNoticeIcon(n: Notice): IconName {
  if (isPreOrder(n)) return "clipboard";
  if (n.source === "general") return "megaphone";

  if (n.live_status === "completed") return "checks";

  if (n.live_status === "unavailable") return "info";

  if (priorityOf(n) === "urgent") return "bolt";

  if (n.live_status === "in_progress") return "activity";

  if (n.live_status === "awaiting_approval") return "shield";

  if (n.live_status === "needs_correction") return "alert";

  if (n.notification_type === "job_assigned") return "user";

  return "clipboard";
}

function getTone(n: Notice) {
  if (n.live_status === "unavailable") return "muted";
  if (n.live_status === "completed") return "success";
  if (priorityOf(n) === "urgent") return "urgent";
  if (priorityOf(n) === "high") return "high";
  if (isPreOrder(n)) return "blue";
  if (n.source === "general") return "hr";
  return "blue";
}

function statusTone(status: string) {
  if (status === "completed") return "success";

  if (
    ["unavailable", "skipped", "blocked"].includes(status)
  ) {
    return "muted";
  }

  if (status === "awaiting_approval") return "high";
  if (status === "needs_correction") return "urgent";
  if (status === "in_progress") return "active";

  return "blue";
}

function getActionLabel(n: Notice) {
  if (
    n.live_status === "unavailable" ||
    n.notification_type === "job_taken" ||
    !n.task_id
  ) {
    return "Open production";
  }

  if (n.live_status === "in_progress") {
    return "View active job";
  }

  if (n.live_status === "completed") {
    return "View completed job";
  }

  return "View job";
}

// =====================================================
// NOTIFICATION CENTER
// =====================================================

export default function NotificationCenter({
  accountId, role, onOpenProduction, onOpenPreOrder, onOpenWorkspace,
}: {
  accountId: string;
  role: "admin" | "employee";
  onOpenWorkspace: (page: "attendance" | "holidays", notice: Notice) => void;
  onOpenProduction: (notice: Notice) => void;
  onOpenPreOrder: (target: {kind: "artwork" | "sample"; id: string} | null) => void;
}) {
  const [items, setItems] = useState<Notice[]>([]);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("All");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [serverTime, setServerTime] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [expanded, setExpanded] = useState<string[]>([]);
  const [collapsedGroups, setCollapsedGroups] =
    useState<string[]>([]);

  const [lastUpdated, setLastUpdated] =
    useState<Date | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const actionLock = useRef(false);
  const panelId = useId();
  const previousCount = useRef<number | null>(null);
  const [ringing, setRinging] = useState(false);
  useEffect(() => {
    if (previousCount.current !== null && count > previousCount.current) {
      setRinging(true);
    }
    previousCount.current = count;
  }, [count]);
  useEffect(() => {
    if (!ringing) return;
    const timer = window.setTimeout(() => setRinging(false), 700);
    return () => window.clearTimeout(timer);
  }, [ringing]);
  const panel = useRef<HTMLElement>(null);
  const sizeKey = "workguard360.notification-size.v1";
  const [size, setSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(sizeKey) || "null");
      if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
        return { width: Math.max(360, saved.width), height: Math.max(480, saved.height) };
      }
    } catch { /* Storage may be unavailable. */ }
    return { width: 490, height: 790 };
  });
  const drag = useRef<{ x: number; y: number; width: number; height: number; maxWidth: number; maxHeight: number } | null>(null);
  const [bounds, setBounds] = useState({ width: 490, height: 790 });

  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = root.current?.getBoundingClientRect();
      if (!rect) return;
      setBounds({ width: Math.max(1, window.innerWidth - rect.left - 14), height: Math.max(1, window.innerHeight - rect.bottom - 29) });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  useEffect(() => {
    try { localStorage.setItem(sizeKey, JSON.stringify(size)); } catch { /* Optional persistence. */ }
  }, [size]);

  function resizeTo(width: number, height: number, maxWidth = bounds.width, maxHeight = bounds.height) {
    setSize({
      width: Math.min(maxWidth, Math.max(Math.min(360, maxWidth), width)),
      height: Math.min(maxHeight, Math.max(Math.min(480, maxHeight), height)),
    });
  }

  function startResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !panel.current) return;
    event.preventDefault();
    const rect = panel.current.getBoundingClientRect();
    drag.current = { x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, maxWidth: window.innerWidth - rect.left - 14, maxHeight: window.innerHeight - rect.top - 14 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    resizeTo(start.width + event.clientX - start.x, start.height + event.clientY - start.y, start.maxWidth, start.maxHeight);
  }


  // =====================================================
  // FETCH NOTIFICATIONS
  // =====================================================

  const refresh = useCallback(async () => {
    const version = ++request.current;

    setRefreshing(true);

    try {
      const [list, unread] = await Promise.all([
        fetch(API, {
          headers: authHeaders(),
        }),

        fetch(`${API}/unread-count`, {
          headers: authHeaders(),
        }),
      ]);

      if (!list.ok || !unread.ok) {
        throw new Error();
      }

      const [data, total] = await Promise.all([
        list.json(),
        unread.json(),
      ]);

      if (version !== request.current) return;

      setItems(data.notifications ?? []);
      setServerTime(typeof data.server_time === "string" ? data.server_time : "");
      setCount(total.unreadCount ?? 0);
      setError("");
      setLoaded(true);
      setLastUpdated(new Date());
    } catch {
      if (version === request.current) {
        setError(
          "Unable to refresh notifications. Please retry."
        );
      }
    } finally {
      if (version === request.current) {
        setRefreshing(false);
      }
    }
  }, []);

  // =====================================================
  // LIVE REFRESH
  // =====================================================

  useEffect(() => {
    void refresh();

    const timer = window.setInterval(() => {
      void refresh();
    }, 5000);

    return () => {
      window.clearInterval(timer);
      request.current++;
    };
  }, [refresh]);

  // =====================================================
  // CLOSE PANEL
  // =====================================================

  useEffect(() => {
    if (!open) return;

    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        bell.current?.focus();
      }
    };

    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);

    return () => {
      document.removeEventListener(
        "pointerdown",
        outside
      );

      document.removeEventListener(
        "keydown",
        escape
      );
    };
  }, [open]);

  // =====================================================
  // READ ACTIONS
  // =====================================================

  async function markRead(id?: string) {
    if (actionLock.current) return;

    actionLock.current = true;

    setBusy(true);
    setActionError("");

    try {
      const response = await fetch(
        id
          ? `${API}/${encodeURIComponent(id)}/read`
          : `${API}/read-all`,
        {
          method: "PATCH",
          headers: authHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error();
      }

      await refresh();
    } catch {
      setActionError(
        "Unable to update notifications. Please try again."
      );
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  // =====================================================
  // FILTERS AND SUMMARY
  // =====================================================

  const priorityCount = items.filter(
    (n) => !n.is_read && isPriority(n)
  ).length;

  const productionCount = items.filter(
    (n) => !n.is_read && n.source === "production"
  ).length;

  const hasUrgent = items.some(
    (n) =>
      !n.is_read &&
      priorityOf(n) === "urgent" &&
      !["completed", "unavailable", "skipped"].includes(
        n.live_status || ""
      )
  );

  const query = search.trim().toLowerCase();

  const visible = items.filter((n) => {
    const matchesFilter =
      filter === "All" ||
      (filter === "Production" &&
        n.source === "production") ||
      (filter === "Pre-Order" && isPreOrder(n)) ||
      (filter === "HR" &&
        n.source === "general" && !isPreOrder(n)) ||
      (filter === "Unread" && !n.is_read) ||
      (filter === "Priority" && isPriority(n));

    const matchesSearch =
      !query ||
      [
        n.title,
        n.message,
        n.notification_type,
        n.priority,
        n.live_status,
        liveLabels[n.live_status || ""],
        noticeCategory(n),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);

    return matchesFilter && matchesSearch;
  });

  const stats: {
    label: Filter;
    value: number;
    icon: IconName;
    tone: string;
  }[] = [
    {
      label: "Unread",
      value: count,
      icon: "mail",
      tone: "blue",
    },
    {
      label: "Priority",
      value: priorityCount,
      icon: "bolt",
      tone: "urgent",
    },
    {
      label: "Production",
      value: productionCount,
      icon: "activity",
      tone: "blue",
    },
  ];

  function toggleExpanded(id: string) {
    setExpanded((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id]
    );
  }

  function toggleGroup(group: string) {
    setCollapsedGroups((previous) =>
      previous.includes(group)
        ? previous.filter((value) => value !== group)
        : [...previous, group]
    );
  }

  function navigateToJob(n: Notice) {
    setOpen(false);

    const workspace = alertWorkspace(n);
    if (workspace) {
      onOpenWorkspace(workspace, n);
      return;
    }
    if (isPreOrder(n)) {
      const match = n.message.match(/\s\[preorder:(artwork|sample):(\d{1,18})\]$/);
      onOpenPreOrder(match ? {kind: match[1] === "sample" ? "sample" : "artwork", id: match[2]} : null);
      return;
    }
    onOpenProduction(
      n.live_status === "unavailable" ||
        n.notification_type === "job_taken"
        ? {
            ...n,
            task_id: null,
            order_id: null,
          }
        : n
    );
  }

  const importantAlerts = useImportantNotifications({
    accountId, role, notices: items, loaded, serverTime,
    openNotice: n => {
      navigateToJob(n);
      if (!n.is_read) void markRead(n.id);
    },
  });

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <div className="wgn-center" ref={root}>
      {importantAlerts.popup}
      <button
        ref={bell}
        type="button"
        className={[
          "wgn-bell",
          ringing ? "wgn-bell-ringing" : "",
          open ? "wgn-bell-open" : "",
          hasUrgent ? "wgn-bell-urgent" : "",
        ].join(" ")}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          event.currentTarget.style.setProperty("--bell-x", `${event.clientX - rect.left}px`);
          event.currentTarget.style.setProperty("--bell-y", `${event.clientY - rect.top}px`);
        }}
        onPointerLeave={(event) => {
          event.currentTarget.style.removeProperty("--bell-x");
          event.currentTarget.style.removeProperty("--bell-y");
        }}
        aria-label={`Notifications, ${count} unread`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpen((value) => !value);
          void refresh();
        }}
      >
        <Icon name="bell" size={21} />

        {count > 0 && (
          <span className="wgn-count">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <section
          id={panelId}
          className="wgn-panel"
          ref={panel}
          style={{ "--wgn-panel-width": `${Math.min(size.width, bounds.width)}px`, "--wgn-panel-height": `${Math.min(size.height, bounds.height)}px` } as React.CSSProperties}
          aria-label="Notification center"
        >
          {/* HEADER */}

          <div className="wgn-heading">
            <div className="wgn-heading-icon">
              <Icon name="bell" size={24} />
            </div>

            <div className="wgn-heading-text">
              <span className="wgn-eyebrow">
                WORKGUARD 360
              </span>

              <h3>Notifications</h3>

              <small>Stay informed. Stay in control.</small>
            </div>

            <button
              type="button"
              className="wgn-icon-button"
              aria-label="Refresh notifications"
              title="Refresh notifications"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <Icon
                name="refresh"
                className={
                  refreshing ? "wgn-spinning" : ""
                }
              />
            </button>

            <button
              type="button"
              className="wgn-icon-button"
              aria-label="Close notifications"
              title="Close"
              onClick={() => {
                setOpen(false);
                bell.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          </div>

          {importantAlerts.setting}

          {/* SUMMARY */}

          <div className="wgn-summary">
            {stats.map((stat) => (
              <button
                key={stat.label}
                type="button"
                className={`wgn-stat wgn-stat-${stat.tone}`}
                aria-pressed={filter === stat.label}
                title={`Filter ${stat.label.toLowerCase()} notifications`}
                onClick={() =>
                  setFilter((current) =>
                    current === stat.label
                      ? "All"
                      : stat.label
                  )
                }
              >
                <Icon name={stat.icon} size={17} />

                <strong>{stat.value}</strong>

                <span>{stat.label}</span>
              </button>
            ))}
          </div>

          {/* SEARCH */}

          <div className="wgn-search-wrap">
            <div className="wgn-search">
              <Icon name="search" size={17} />

              <input
                type="search"
                aria-label="Search notifications"
                placeholder="Search jobs, orders, notifications..."
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
              />

              {search && (
                <button
                  type="button"
                  className="wgn-search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                >
                  <Icon name="close" size={15} />
                </button>
              )}
            </div>
          </div>

          {/* FILTERS */}

          <div className="wgn-filters">
            {FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === "Priority" && (
                  <Icon name="bolt" size={13} />
                )}

                {value}
              </button>
            ))}
          </div>

          {/* TOOLBAR */}

          <div className="wgn-toolbar">
            <span>
              {visible.length}{" "}
              {visible.length === 1
                ? "notification"
                : "notifications"}
            </span>

            <button
              type="button"
              disabled={busy || !count}
              onClick={() => void markRead()}
            >
              <Icon name="checks" size={15} />
              Mark all read
            </button>
          </div>

          {/* ERRORS */}

          {(error || actionError) && (
            <div className="wgn-error" role="alert">
              <Icon name="alert" size={17} />

              <span>{actionError || error}</span>

              {error && (
                <button
                  type="button"
                  onClick={() => void refresh()}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* NOTIFICATION STREAM */}

          <div className="wgn-list">
            {!visible.length ? (
              <div className="wgn-empty">
                <div className="wgn-empty-icon">
                  <Icon
                    name={
                      !loaded && !error
                        ? "refresh"
                        : "empty"
                    }
                    size={30}
                    className={
                      !loaded && !error
                        ? "wgn-spinning"
                        : ""
                    }
                  />
                </div>

                <strong>
                  {!loaded
                    ? error
                      ? "Notifications unavailable"
                      : "Loading notifications"
                    : search
                      ? "No search results"
                      : filter === "Unread"
                        ? "You're all caught up"
                        : "No matching notifications"}
                </strong>

                <p>
                  {!loaded
                    ? error
                      ? "Please refresh to try again."
                      : "Fetching your latest updates."
                    : search
                      ? "Try another job name or order reference."
                      : "New matching updates will appear here."}
                </p>

                {(search || filter !== "All") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setFilter("All");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              GROUPS.map((group) => {
                const groupItems = visible.filter(
                  (n) => getGroup(n.created_at) === group
                );

                if (!groupItems.length) return null;

                const collapsed =
                  collapsedGroups.includes(group);

                return (
                  <div
                    className="wgn-group"
                    key={group}
                  >
                    <button
                      type="button"
                      className="wgn-group-heading"
                      aria-expanded={!collapsed}
                      onClick={() => toggleGroup(group)}
                    >
                      <span>{group}</span>

                      <span className="wgn-group-count">
                        {groupItems.length}
                      </span>

                      <span className="wgn-group-line" />

                      <Icon
                        name="chevron"
                        size={15}
                        className={
                          collapsed ? "wgn-collapsed" : ""
                        }
                      />
                    </button>

                    {!collapsed &&
                      groupItems.map((n) => {
                        const priority = priorityOf(n);
                        const isExpanded =
                          expanded.includes(n.id);

                        const status =
                          n.source === "production"
                            ? n.live_status
                            : null;

                        return (
                          <article
                            key={n.id}
                            className={[
                              "wgn-item",
                              `wgn-tone-${getTone(n)}`,
                              n.is_read
                                ? "wgn-read"
                                : "wgn-unread",
                            ].join(" ")}
                          >
                            <div className="wgn-card-top">
                              <div className="wgn-event-icon">
                                <Icon
                                  name={getNoticeIcon(n)}
                                  size={21}
                                />
                              </div>

                              <div className="wgn-card-content">
                                <div className="wgn-meta">
                                  <span className="wgn-category">
                                    {noticeCategory(n).toUpperCase()}
                                  </span>

                                  {isPriority(n) && (
                                    <span
                                      className={`wgn-priority wgn-priority-${priority}`}
                                    >
                                      <Icon
                                        name="bolt"
                                        size={11}
                                      />

                                      {priority === "urgent"
                                        ? "URGENT"
                                        : "HIGH PRIORITY"}
                                    </span>
                                  )}

                                  {!n.is_read && (
                                    <span
                                      className="wgn-unread-dot"
                                      aria-label="Unread"
                                      title="Unread notification"
                                    />
                                  )}
                                </div>

                                <h4>{n.title}</h4>

                                <p
                                  className={[
                                    "wgn-message",
                                    isExpanded
                                      ? "wgn-message-expanded"
                                      : "",
                                  ].join(" ")}
                                >
                                  {n.message.replace(/\s\[preorder:(artwork|sample):\d{1,18}\]$/, "")}
                                </p>

                                <time
                                  dateTime={n.created_at}
                                  title={new Date(
                                    n.created_at
                                  ).toLocaleString()}
                                  className="wgn-time"
                                >
                                  <Icon
                                    name="clock"
                                    size={12}
                                  />

                                  {relativeTime(
                                    n.created_at
                                  )}
                                </time>
                              </div>
                            </div>

                            {/* LIVE STATUS */}

                            {status && (
                              <div
                                className={`wgn-status wgn-status-${statusTone(
                                  status
                                )}`}
                              >
                                <span className="wgn-status-dot" />

                                <span className="wgn-status-label">
                                  Current status
                                </span>

                                <strong>
                                  {liveLabels[status] ||
                                    status.replace(/_/g, " ")}
                                </strong>

                                <Icon
                                  name={
                                    status === "completed"
                                      ? "check"
                                      : "activity"
                                  }
                                  size={14}
                                />
                              </div>
                            )}

                            {/* EXPANDED DETAILS */}

                            {isExpanded && (
                              <div className="wgn-details">
                                <div>
                                  <span>Notification event</span>

                                  <strong>
                                    {n.notification_type.replace(
                                      /_/g,
                                      " "
                                    )}
                                  </strong>
                                </div>

                                <div>
                                  <span>Original event time</span>

                                  <strong>
                                    {new Date(
                                      n.created_at
                                    ).toLocaleString()}
                                  </strong>
                                </div>

                                <div>
                                  <span>Priority at notification</span>

                                  <strong>
                                    {priority}
                                  </strong>
                                </div>

                                {n.source === "production" && (
                                  <p>
                                    The original message is
                                    preserved above. Current
                                    job status is displayed
                                    separately.
                                  </p>
                                )}
                              </div>
                            )}

                            {/* ACTIONS */}

                            <div className="wgn-actions">
                              {(n.source === "production" || isPreOrder(n) || alertWorkspace(n)) && (
                                <button
                                  type="button"
                                  className="wgn-primary-action"
                                  onClick={() =>
                                    navigateToJob(n)
                                  }
                                >
                                  {isPreOrder(n) ? "Open pre-order" : alertWorkspace(n) === "attendance" ? "Open regularization" : alertWorkspace(n) === "holidays" ? "Open announcements" : getActionLabel(n)}

                                  <Icon
                                    name="arrow"
                                    size={14}
                                  />
                                </button>
                              )}

                              <button
                                type="button"
                                className="wgn-detail-action"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  toggleExpanded(n.id)
                                }
                              >
                                {isExpanded
                                  ? "Less"
                                  : "Details"}

                                <Icon
                                  name="chevron"
                                  size={13}
                                  className={
                                    isExpanded
                                      ? "wgn-rotated"
                                      : ""
                                  }
                                />
                              </button>

                              {!n.is_read ? (
                                <button
                                  type="button"
                                  className="wgn-read-action"
                                  disabled={busy}
                                  title="Mark as read"
                                  onClick={() =>
                                    void markRead(n.id)
                                  }
                                >
                                  <Icon
                                    name="check"
                                    size={15}
                                  />

                                  Read
                                </button>
                              ) : (
                                <span className="wgn-read-label">
                                  <Icon
                                    name="checks"
                                    size={14}
                                  />

                                  Read
                                </span>
                              )}
                            </div>
                          </article>
                        );
                      })}
                  </div>
                );
              })
            )}
          </div>

          {/* LIVE FOOTER */}

          <footer className="wgn-footer">
            <div className="wgn-live">
              <span
                className={[
                  "wgn-live-dot",
                  error
                    ? "wgn-live-offline"
                    : !loaded
                      ? "wgn-live-pending"
                      : "",
                ].join(" ")}
              />

              <span>
                {error
                  ? "Refresh unavailable"
                  : !loaded
                    ? "Connecting"
                    : "Live updates"}
              </span>
            </div>

            <span
              title={
                lastUpdated
                  ? `Last refreshed: ${lastUpdated.toLocaleTimeString()}`
                  : "Waiting for first refresh"
              }
            >
              Every 5 seconds
            </span>

            <span className="wgn-footer-divider" />

            <span>Latest 100</span>
          </footer>
          <button
            type="button"
            className="wgn-resize-grip"
            aria-label="Resize notification window. Use arrow keys to adjust size."
            title="Drag to resize window"
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={(event) => {
              const rect = panel.current?.getBoundingClientRect();
              if (!rect || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault();
              resizeTo(rect.width + (event.key === "ArrowRight" ? 20 : event.key === "ArrowLeft" ? -20 : 0), rect.height + (event.key === "ArrowDown" ? 20 : event.key === "ArrowUp" ? -20 : 0));
            }}
          />
        </section>
      )}
    </div>
  );
}
