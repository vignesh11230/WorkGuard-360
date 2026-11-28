
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ClipboardList,
  Factory,
  FileText,
  CalendarCheck,
  AlertCircle,
  RefreshCw,
  X,
} from "lucide-react";
import "./HeaderNotifications.css";
import { authHeaders } from "../utils/auth";

interface HeaderProps {
  apiConnected: boolean;
}

interface Notification {
  id: string;
  title: string;
  message: string;
  notification_type: string;
  is_read: boolean;
  created_at: string;
  source?: "general" | "production";
  task_id?: string | null;
  order_id?: string | null;
  priority?: string;
}

type NotificationFilter =
  | "all"
  | "unread"
  | "production"
  | "hr";

const API_URL =
  "http://localhost:4000/api/notifications";

const FILTERS: {
  value: NotificationFilter;
  label: string;
}[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "production", label: "Production" },
  { value: "hr", label: "HR" },
];

function isProduction(notification: Notification) {
  return (
    notification.source === "production" ||
    notification.id.startsWith("production-")
  );
}

function formatTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Time unavailable";
  }

  const seconds = Math.max(
    0,
    Math.floor((Date.now() - date.getTime()) / 1000)
  );

  if (seconds < 60) return "Just now";

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days}d ago`;
  }

  return date.toLocaleDateString();
}

function NotificationIcon({
  notification,
}: {
  notification: Notification;
}) {
  const type = (
    notification.notification_type || ""
  ).toLowerCase();

  if (type.includes("instruction")) {
    return <FileText size={20} />;
  }

  if (
    type.includes("correction") ||
    type.includes("reject") ||
    type.includes("overdue")
  ) {
    return <AlertCircle size={20} />;
  }

  if (
    type.includes("assign") ||
    type.includes("ready")
  ) {
    return <ClipboardList size={20} />;
  }

  if (isProduction(notification)) {
    return <Factory size={20} />;
  }

  if (
    type.includes("leave") ||
    type.includes("pto") ||
    type.includes("attendance")
  ) {
    return <CalendarCheck size={20} />;
  }

  return <BellRing size={20} />;
}

function Header({ apiConnected }: HeaderProps) {
  const [notifications, setNotifications] =
    useState<Notification[]>([]);

  const [unreadCount, setUnreadCount] = useState(0);

  const [showNotifications, setShowNotifications] =
    useState(false);

  const [filter, setFilter] =
    useState<NotificationFilter>("all");

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const wrapperRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const fetchingRef = useRef(false);
  const updatingRef = useRef(false);

  const fetchNotifications = useCallback(async () => {
    if (fetchingRef.current || updatingRef.current) {
      return;
    }

    fetchingRef.current = true;
    setRefreshing(true);

    try {
      const [listResponse, countResponse] =
        await Promise.all([
          fetch(API_URL, {
            headers: authHeaders(),
            cache: "no-store",
          }),

          fetch(`${API_URL}/unread-count`, {
            headers: authHeaders(),
            cache: "no-store",
          }),
        ]);

      if (!listResponse.ok || !countResponse.ok) {
        throw new Error(
          "Unable to load notifications."
        );
      }

      const [listData, countData] =
        await Promise.all([
          listResponse.json(),
          countResponse.json(),
        ]);

      if (
        !Array.isArray(listData.notifications) ||
        typeof countData.unreadCount !== "number"
      ) {
        throw new Error("Invalid notification response.");
      }

      setNotifications(listData.notifications);
      setUnreadCount(countData.unreadCount);
      setError("");
    } catch {
      setError("Notifications unavailable. Please retry.");
    } finally {
      fetchingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  // Automatic notification refresh

  useEffect(() => {
    void fetchNotifications();

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchNotifications();
      }
    }, 10000);

    const handleFocus = () => {
      void fetchNotifications();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchNotifications]);

  // Close when clicking outside or pressing Escape

  useEffect(() => {
    if (!showNotifications) return;

    function handleOutsideClick(event: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setShowNotifications(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setShowNotifications(false);
        bellRef.current?.focus();
      }
    }

    document.addEventListener(
      "mousedown",
      handleOutsideClick
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [showNotifications]);

  // Mark individual notification as read

  async function markAsRead(id: string) {
    if (updatingRef.current || fetchingRef.current) {
      return;
    }

    updatingRef.current = true;
    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/${encodeURIComponent(id)}/read`,
        {
          method: "PATCH",
          headers: authHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error(
          "Unable to update notification."
        );
      }

      setNotifications((previous) =>
        previous.map((notification) =>
          notification.id === id
            ? { ...notification, is_read: true }
            : notification
        )
      );

      setUnreadCount((previous) =>
        Math.max(0, previous - 1)
      );

      setError("");
    } catch {
      setError("Unable to mark notification as read.");
      return;
    } finally {
      updatingRef.current = false;
      setLoading(false);
    }

    await fetchNotifications();
  }

  // Mark all HR and production notifications as read

  async function markAllAsRead() {
    if (updatingRef.current || fetchingRef.current) {
      return;
    }

    updatingRef.current = true;
    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/read-all`,
        {
          method: "PATCH",
          headers: authHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error(
          "Unable to update notifications."
        );
      }

      setNotifications((previous) =>
        previous.map((notification) => ({
          ...notification,
          is_read: true,
        }))
      );

      setUnreadCount(0);
      setError("");
    } catch {
      setError("Unable to mark all notifications as read.");
      return;
    } finally {
      updatingRef.current = false;
      setLoading(false);
    }

    await fetchNotifications();
  }

  // Notification filters

  const filteredNotifications = notifications.filter(
    (notification) => {
      switch (filter) {
        case "unread":
          return !notification.is_read;

        case "production":
          return isProduction(notification);

        case "hr":
          return !isProduction(notification);

        default:
          return true;
      }
    }
  );

  const productionCount = notifications.filter(
    isProduction
  ).length;

  const hrCount =
    notifications.length - productionCount;

  function getFilterCount(value: NotificationFilter) {
    switch (value) {
      case "unread":
        return unreadCount;

      case "production":
        return productionCount;

      case "hr":
        return hrCount;

      default:
        return notifications.length;
    }
  }

  return (
    <header className="dashboard-header">
      <div>
        <p className="eyebrow">
          WORKFORCE MANAGEMENT
        </p>

        <h1>WorkGuard 360</h1>

        <p className="subtitle">
          Employee management dashboard
        </p>
      </div>

      <div className="header-actions">
        <div
          className="notification-wrapper"
          ref={wrapperRef}
        >
          <button
            ref={bellRef}
            type="button"
            className={`notification-bell wg-notification-bell ${
              unreadCount > 0 ? "has-unread" : ""
            }`}
            onClick={() => {
              setShowNotifications(
                (previous) => !previous
              );

              void fetchNotifications();
            }}
            aria-label={`Notifications, ${unreadCount} unread`}
            aria-expanded={showNotifications}
            aria-controls="wg-notification-center"
          >
            <Bell size={22} strokeWidth={1.8} />

            {unreadCount > 0 && (
              <span className="notification-count">
                {unreadCount > 99
                  ? "99+"
                  : unreadCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div
              id="wg-notification-center"
              className="notification-dropdown wg-notification-center"
              role="region"
              aria-label="Notification center"
            >
              {/* Notification center header */}

              <div className="wg-nc-header">
                <div className="wg-nc-heading">
                  <div className="wg-nc-heading-icon">
                    <BellRing size={22} />
                  </div>

                  <div>
                    <span className="wg-nc-eyebrow">
                      WORKSPACE ACTIVITY
                    </span>

                    <h3>Notifications</h3>

                    <p>
                      Stay updated with your workspace.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  className="wg-nc-icon-button"
                  aria-label="Close notifications"
                  title="Close"
                  onClick={() => {
                    setShowNotifications(false);
                    bellRef.current?.focus();
                  }}
                >
                  <X size={19} />
                </button>
              </div>

              {/* Live notification summary */}

              <div className="wg-nc-summary">
                <div className="wg-nc-live">
                  <span className="wg-nc-live-dot" />

                  <span>
                    {error
                      ? "Connection issue"
                      : refreshing
                      ? "Syncing"
                      : "Auto refresh"}
                  </span>
                </div>

                <span className="wg-nc-unread-total">
                  {unreadCount} unread
                </span>

                <button
                  type="button"
                  className="wg-nc-icon-button"
                  title="Refresh notifications"
                  aria-label="Refresh notifications"
                  disabled={refreshing || loading}
                  onClick={() =>
                    void fetchNotifications()
                  }
                >
                  <RefreshCw
                    size={16}
                    className={
                      refreshing ? "wg-nc-spinning" : ""
                    }
                  />
                </button>
              </div>

              {/* Notification category filters */}

              <div
                className="wg-nc-filters"
                aria-label="Notification filters"
              >
                {FILTERS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`wg-nc-filter ${
                      filter === item.value
                        ? "active"
                        : ""
                    }`}
                    aria-pressed={
                      filter === item.value
                    }
                    onClick={() =>
                      setFilter(item.value)
                    }
                  >
                    {item.label}

                    <span>
                      {getFilterCount(item.value)}
                    </span>
                  </button>
                ))}
              </div>

              {/* Error message */}

              {error && (
                <div
                  className="wg-nc-error"
                  role="alert"
                >
                  <AlertCircle size={17} />
                  <span>{error}</span>
                </div>
              )}

              {/* Notification list */}

              <div
                className="notification-list wg-nc-list"
                aria-busy={refreshing}
              >
                {filteredNotifications.length === 0 ? (
                  <div className="wg-nc-empty">
                    <div className="wg-nc-empty-icon">
                      <Bell size={32} />
                    </div>

                    <h4>
                      {refreshing
                        ? "Loading notifications"
                        : error
                        ? "Unable to display notifications"
                        : filter === "unread"
                        ? "You're all caught up"
                        : "No notifications"}
                    </h4>

                    <p>
                      {refreshing
                        ? "Checking your workspace activity."
                        : error
                        ? "Use the refresh button to retry."
                        : filter === "production"
                        ? "Production updates will appear here."
                        : filter === "hr"
                        ? "HR updates will appear here."
                        : "New workspace updates will appear here."}
                    </p>
                  </div>
                ) : (
                  filteredNotifications.map(
                    (notification) => {
                      const production =
                        isProduction(notification);

                      const priority = (
                        notification.priority || "normal"
                      ).toLowerCase();

                      const highPriority = [
                        "high",
                        "urgent",
                        "critical",
                      ].includes(priority);

                      return (
                        <article
                          key={notification.id}
                          className={`notification-item wg-nc-item ${
                            notification.is_read
                              ? "read"
                              : "unread"
                          } ${
                            production
                              ? "production"
                              : "general"
                          }`}
                        >
                          <div
                            className={`wg-nc-item-icon ${
                              production
                                ? "production"
                                : "general"
                            } ${
                              highPriority
                                ? "high-priority"
                                : ""
                            }`}
                          >
                            <NotificationIcon
                              notification={notification}
                            />
                          </div>

                          <div className="wg-nc-content">
                            <div className="wg-nc-item-title">
                              <strong>
                                {notification.title}
                              </strong>

                              {!notification.is_read && (
                                <span
                                  className="wg-nc-unread-dot"
                                  aria-label="Unread"
                                />
                              )}
                            </div>

                            <p>
                              {notification.message}
                            </p>

                            <div className="wg-nc-meta">
                              <span
                                className={`wg-nc-category ${
                                  production
                                    ? "production"
                                    : "general"
                                }`}
                              >
                                {production
                                  ? "Production"
                                  : "HR"}
                              </span>

                              {highPriority && (
                                <span className="wg-nc-priority">
                                  {priority}
                                </span>
                              )}

                              <time
                                dateTime={
                                  notification.created_at
                                }
                                title={new Date(
                                  notification.created_at
                                ).toLocaleString()}
                              >
                                {formatTime(
                                  notification.created_at
                                )}
                              </time>
                            </div>
                          </div>

                          {!notification.is_read && (
                            <button
                              type="button"
                              className="wg-nc-read-button"
                              title="Mark as read"
                              aria-label={`Mark ${notification.title} as read`}
                              disabled={
                                loading || refreshing
                              }
                              onClick={() =>
                                void markAsRead(
                                  notification.id
                                )
                              }
                            >
                              <Check size={17} />
                            </button>
                          )}
                        </article>
                      );
                    }
                  )
                )}
              </div>

              {/* Notification center footer */}

              <div className="wg-nc-footer">
                <span>
                  {filteredNotifications.length} shown
                </span>

                <button
                  type="button"
                  className="wg-nc-mark-all"
                  disabled={
                    loading ||
                    refreshing ||
                    unreadCount === 0
                  }
                  onClick={() =>
                    void markAllAsRead()
                  }
                >
                  <CheckCheck size={17} />

                  {loading
                    ? "Updating..."
                    : "Mark all as read"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Existing API connection indicator */}

        <span
          className={`status-badge ${
            apiConnected
              ? "connected"
              : "disconnected"
          }`}
        >
          {apiConnected
            ? "API Connected"
            : "API Disconnected"}
        </span>
      </div>
    </header>
  );
}

export default Header;
