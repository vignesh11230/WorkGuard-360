
import { useCallback, useEffect, useState } from "react";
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
}

const API_URL = "http://localhost:4000/api/notifications";

function Header({ apiConnected }: HeaderProps) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchNotifications = useCallback(async () => {
    try {
      const response = await fetch(API_URL, {
        headers: authHeaders(),
      });

      if (!response.ok) {
        throw new Error("Unable to load notifications.");
      }

      const data = await response.json();
      setNotifications(data.notifications ?? []);

      const unread = (data.notifications ?? []).filter(
        (item: Notification) => !item.is_read
      ).length;

      setUnreadCount(unread);
      setError("");
    } catch {
      setError("Notifications unavailable.");
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();

    const interval = window.setInterval(() => {
      void fetchNotifications();
    }, 30000);

    return () => window.clearInterval(interval);
  }, [fetchNotifications]);

  async function markAsRead(id: string) {
    try {
      const response = await fetch(`${API_URL}/${id}/read`, {
        method: "PATCH",
        headers: authHeaders(),
      });

      if (!response.ok) {
        throw new Error("Unable to update notification.");
      }

      await fetchNotifications();
    } catch {
      setError("Unable to mark notification as read.");
    }
  }

  async function markAllAsRead() {
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/read-all`, {
        method: "PATCH",
        headers: authHeaders(),
      });

      if (!response.ok) {
        throw new Error("Unable to update notifications.");
      }

      await fetchNotifications();
    } catch {
      setError("Unable to mark all notifications as read.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <header className="dashboard-header">
      <div>
        <p className="eyebrow">WORKFORCE MANAGEMENT</p>
        <h1>WorkGuard 360</h1>
        <p className="subtitle">
          Employee management dashboard
        </p>
      </div>

      <div className="header-actions">
        <div className="notification-wrapper">
          <button
            type="button"
            className="notification-bell"
            onClick={() => {
              setShowNotifications((previous) => !previous);
              void fetchNotifications();
            }}
            aria-label={`Notifications, ${unreadCount} unread`}
          >
            <span aria-hidden="true">🔔</span>

            {unreadCount > 0 && (
              <span className="notification-count">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="notification-dropdown">
              <div className="notification-heading">
                <h3>Notifications</h3>

                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllAsRead()}
                    disabled={loading}
                  >
                    Mark all read
                  </button>
                )}
              </div>

              {error && (
                <p className="error-message">{error}</p>
              )}

              {notifications.length === 0 ? (
                <p className="notification-empty">
                  No notifications yet.
                </p>
              ) : (
                <div className="notification-list">
                  {notifications.map((notification) => (
                    <div
                      key={notification.id}
                      className={`notification-item ${
                        notification.is_read ? "read" : "unread"
                      }`}
                    >
                      <div>
                        <strong>{notification.title}</strong>
                        <p>{notification.message}</p>
                        <small>
                          {new Date(
                            notification.created_at
                          ).toLocaleString()}
                        </small>
                      </div>

                      {!notification.is_read && (
                        <button
                          type="button"
                          onClick={() =>
                            void markAsRead(notification.id)
                          }
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <span
          className={`status-badge ${
            apiConnected ? "connected" : "disconnected"
          }`}
        >
          {apiConnected ? "API Connected" : "API Disconnected"}
        </span>
      </div>
    </header>
  );
}

export default Header;
