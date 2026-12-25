import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import "./ImportantNotifications.css";

export type ImportantNotice = {
  id: string;
  title: string;
  message: string;
  notification_type: string;
  is_read: boolean;
  created_at: string;
  source: "general" | "production";
  priority: string;
  task_id: string | null;
  order_id: string | null;
  live_status?: string | null;
};
type Kind = "assigned" | "alteration" | "approver" | "attendance" | "announcement" | "approved" | "rejected" | "sent";
type Role = "admin" | "employee";
type Alert = { notice: ImportantNotice; kind: Kind };

const styles: Record<Kind, { label: string; color: string; path: string }> = {
  assigned: { label: "Job assigned", color: "#2563eb", path: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a7 7 0 0 1 7-7h2m5 1v8m-4-4h8" },
  alteration: { label: "Important alteration", color: "#a95608", path: "m12 3 10 18H2L12 3Zm0 7v4m0 3v.1" },
  approver: { label: "Approval required", color: "#7c3aed", path: "M9 5H5v16h14V5h-4M9 3h6v4H9zm-1 11 3 3 5-6" },
  attendance: { label: "Attendance regularization", color: "#087e80", path: "M5 4h14v17H5zM8 2v4m8-4v4M5 9h14m-7 3v4l3 1" },
  announcement: { label: "Announcement", color: "#5865bd", path: "M3 10v4h5l10 5V5L8 10H3Zm5 4 2 6h3m8-11v6" },
  approved: { label: "Approved", color: "#16834d", path: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7 12l3 3 7-7" },
  rejected: { label: "Correction required", color: "#dc3545", path: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 8l8 8m0-8-8 8" },
  sent: { label: "Sent for customer approval", color: "#087bb2", path: "m3 3 18 9-18 9 4-9-4-9Zm4 9h14" },
};

const DURATION = 10000;
const TITLE = new Set(["Important job alteration", "Sample plan changed — acknowledgement required"]);

// Strict event allowlist. Routine messages and unassigned production queue work stay in the bell.
export function importantKind(n: ImportantNotice, role: Role): Kind | null {
  if (n.source === "production") {
    if (n.notification_type === "job_assigned" && n.title === "Job assigned to you" && n.live_status !== "unavailable" && !["completed","skipped"].includes(n.live_status || "")) return "assigned";
    if (n.notification_type === "instructions_updated" && TITLE.has(n.title) && n.live_status !== "unavailable" && !["completed","skipped"].includes(n.live_status || "")) return "alteration";
    if (n.notification_type === "job_submitted" && n.title === "Approval required" && n.live_status === "awaiting_approval") return "approver";
    return null;
  }
  if (n.notification_type === "attendance_regularization") return "attendance";
  if (["company_holiday", "company_holiday_updated", "announcement"].includes(n.notification_type)) return "announcement";
  if (n.notification_type !== "pre_order") return null;
  if (TITLE.has(n.title)) return "alteration";
  if (["Artwork assigned", "Job handed over", "Sample preparation required", "Sample assigned"].includes(n.title)) return "assigned";
  if (n.title === "Artwork ready for review") return "approver";
  if (["Artwork internally approved", "Customer artwork approved", "Customer sample approved", "Master filing required"].includes(n.title)) return "approved";
  if (["Artwork correction required", "Customer artwork correction", "Sample correction required"].includes(n.title)) return "rejected";
  if (role === "admin" && ["Artwork sent for customer approval", "Customer sample approval pending"].includes(n.title)) return "sent";
  return null;
}

export const alertMessage = (n: ImportantNotice) => n.message.replace(/\s\[preorder:(artwork|sample):\d{1,18}\]$/, "");
export const alertWorkspace = (n: ImportantNotice): "attendance" | "holidays" | null =>
  n.notification_type === "attendance_regularization" ? "attendance" :
    ["company_holiday", "company_holiday_updated", "announcement"].includes(n.notification_type) ? "holidays" : null;

type Receipt = { baseline: number; seen: string[] };
function readReceipt(key: string): Receipt | null {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    if (data && Number.isFinite(data.baseline) && Array.isArray(data.seen) && data.seen.every((id: unknown) => typeof id === "string")) return data as Receipt;
  } catch { /* Private browsing may block storage. */ }
  return null;
}
function saveReceipt(key: string, value: Receipt) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* In-memory deduplication remains. */ }
}
function readSetting(key: string, fallback: boolean): boolean {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v === "true"; } catch { return fallback; }
}
function saveSetting(key: string, value: boolean) {
  try { localStorage.setItem(key, String(value)); } catch { /* Optional preference persistence. */ }
}
function permission(): NotificationPermission | "unsupported" {
  return typeof window !== "undefined" && window.isSecureContext && "Notification" in window ? window.Notification.permission : "unsupported";
}
const foreground = () => document.visibilityState === "visible" && document.hasFocus();

export function useImportantNotifications({
  accountId, role, notices, loaded, serverTime, openNotice,
}: {
  accountId: string;
  role: Role;
  notices: ImportantNotice[];
  loaded: boolean;
  serverTime: string;
  openNotice: (n: ImportantNotice) => void;
}) {
  const key = "workguard360.important-alerts.v1." + accountId;
  const [queue, setQueue] = useState<Alert[]>([]);
  const receipt = useRef<Receipt | null>(null);
  const openRef = useRef(openNotice);
  openRef.current = openNotice;
  const [desktopPermission, setDesktopPermission] = useState(permission);
  const [desktopEnabled, setDesktopEnabled] = useState(() => readSetting(key + ".native", true));
  const [sound, setSound] = useState(() => readSetting(key + ".sound", false));
  const [visible, setVisible] = useState(foreground);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const nativeEnabled = useRef(desktopEnabled);
  nativeEnabled.current = desktopEnabled;
  const audioRef = useRef<AudioContext | null>(null);
  const nativeAlerts = useRef(new Map<Notification, number>());
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const [n, timer] of nativeAlerts.current) { window.clearTimeout(timer); n.close(); }
      nativeAlerts.current.clear();
      if (audioRef.current) { void audioRef.current.close().catch(() => {}); audioRef.current = null; }
    };
  }, []);
  useEffect(() => {
    const sync = () => { setVisible(foreground()); setDesktopPermission(permission()); };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
    };
  }, []);

  // Browsers require a user gesture before playing audio, including after reload.
  useEffect(() => {
    const unlock = () => {
      if (!soundRef.current) return;
      try {
        audioRef.current ??= new AudioContext();
        if (audioRef.current.state === "suspended") void audioRef.current.resume().catch(() => {});
      } catch { /* An unavailable audio device must not affect notifications. */ }
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => { window.removeEventListener("pointerdown", unlock, true); window.removeEventListener("keydown", unlock, true); };
  }, []);

  const playSound = () => {
    if (!soundRef.current || !audioRef.current || audioRef.current.state !== "running") return;
    try {
      const ctx = audioRef.current;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 740;
      const time = ctx.currentTime;
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.exponentialRampToValueAtTime(0.07, time + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.20);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.21);
    } catch { /* Sound is optional; the alert remains visible. */ }
  };

  const toggleDesktop = async () => {
    const p = permission();
    if (p === "unsupported") return;
    if (p === "granted") {
      const next = !desktopEnabled;
      setDesktopEnabled(next); saveSetting(key + ".native", next);
      setDesktopPermission(p); return;
    }
    if (p === "denied") return;
    try {
      const result = await window.Notification.requestPermission();
      setDesktopPermission(result);
      if (result === "granted") { setDesktopEnabled(true); saveSetting(key + ".native", true); }
    } catch { setDesktopPermission(permission()); }
  };

  const toggleSound = async () => {
    const next = !sound;
    if (next) {
      try {
        audioRef.current ??= new AudioContext();
        await audioRef.current.resume();
      } catch { return; }
    }
    setSound(next); saveSetting(key + ".sound", next);
    soundRef.current = next;
    if (next) playSound();
  };
  // Browser notification alerts are intentionally separate from read receipts.
  // First load establishes a baseline. Existing notices remain in the bell and are not replayed.
  useEffect(() => {
    if (!loaded) return;
    const consume = () => {
      if (!alive.current) return;
      const read = new Set(notices.filter(n => n.is_read).map(n => n.id));
      if (read.size) setQueue(q => q.some(a => read.has(a.notice.id)) ? q.filter(a => !read.has(a.notice.id)) : q);
      let state = readReceipt(key) ?? receipt.current;
      if (!state) {
        const timestamps = notices.map(n => Date.parse(n.created_at)).filter(Number.isFinite);
        state = { baseline: timestamps.length ? Math.max(...timestamps) : Date.parse(serverTime) || Date.now(), seen: notices.map(n => n.id) };
        receipt.current = state;
        saveReceipt(key, state);
        return;
      }
      const seen = new Set(state.seen);
      const incoming = [...notices].filter(n => !seen.has(n.id))
        .sort((a,b) => Date.parse(a.created_at) - Date.parse(b.created_at));
      const candidates: Alert[] = [];
      for (const n of incoming) {
        seen.add(n.id);
        const created = Date.parse(n.created_at);
        if (n.is_read || !Number.isFinite(created) || created < state.baseline) continue;
        const kind = importantKind(n, role);
        if (kind) candidates.push({ notice: n, kind });
      }
      // Also remember routine and read items, so later live-status transitions do not replay them.
      if (incoming.length) {
        const all = [...seen];
        // Retain a generous recent receipt cache (the list API returns at most 100 notices).
        state = { baseline: state.baseline, seen: all.slice(-5000) };
        receipt.current = state;
        saveReceipt(key, state);
      }
      for (const alert of candidates) {
        if (!foreground() && nativeEnabled.current && permission() === "granted") {
          try {
            const native = new window.Notification(alert.notice.title, {
              body: alertMessage(alert.notice),
              tag: key + "." + alert.notice.id,
            });
            const cleanup = () => {
              const timer = nativeAlerts.current.get(native);
              if (timer !== undefined) window.clearTimeout(timer);
              nativeAlerts.current.delete(native);
            };
            native.onclick = () => { window.focus(); openRef.current(alert.notice); native.close(); cleanup(); };
            native.onclose = cleanup;
            native.onerror = () => { const pending = nativeAlerts.current.has(native); cleanup(); if (pending && alive.current) setQueue(q => [...q, alert]); };
            nativeAlerts.current.set(native, window.setTimeout(() => { native.close(); cleanup(); }, DURATION));
            continue;
          } catch { /* Desktop alert not available; show in-app on returning. */ }
        }
        setQueue(q => [...q, alert]);
      }
    };
    // Web Locks serializes delivery across same-origin tabs/browser windows (secure context).
    // If unavailable, browser localStorage plus in-memory deduplication is best effort.
    if (typeof navigator.locks?.request === "function") {
      void navigator.locks.request(key, consume).catch(consume);
    } else {
      consume();
    }
  }, [notices, loaded, key, role, serverTime]);

  // Once displayed, each notification receives its own 10-second countdown.
  const head = queue[0];
  const [displaying, setDisplaying] = useState<string | null>(null);
  useEffect(() => {
    if (head && visible) setDisplaying(head.notice.id);
  }, [head, visible]);
  const active = head && displaying === head.notice.id ? head : null;
  useEffect(() => {
    if (!active) return;
    playSound();
    const id = active.notice.id;
    const timer = window.setTimeout(() => setQueue(q => q.filter(item => item.notice.id !== id)), DURATION);
    return () => window.clearTimeout(timer);
  }, [active]);
  const close = (id: string) => setQueue(q => q.filter(item => item.notice.id !== id));
  const setting = (
    <div className="wg-pulse-settings">
      <div className="wg-pulse-settings-copy">
        <strong>Important alerts</strong>
        <span>{desktopPermission === "unsupported" ? "Desktop requires HTTPS or localhost" : desktopPermission === "denied" ? "Desktop blocked in browser settings" : "Pulse Glow · 10 seconds"}</span>
      </div>
      <button type="button" className="wg-pulse-setting-button" disabled={desktopPermission === "unsupported" || desktopPermission === "denied"} onClick={() => void toggleDesktop()} aria-pressed={desktopPermission === "granted" && desktopEnabled}>
        {desktopPermission === "granted" ? (desktopEnabled ? "Desktop on" : "Desktop off") : "Enable desktop"}
      </button>
      <button type="button" className="wg-pulse-setting-button" onClick={() => void toggleSound()} aria-pressed={sound}>{sound ? "Sound on" : "Sound off"}</button>
    </div>
  );

  const popup = active ? createPortal(
    <aside className="wg-pulse-host" aria-label="Important notification">
      <article key={active.notice.id} className="wg-pulse-card" style={{ "--wg-pulse-color": styles[active.kind].color } as CSSProperties} role="status" aria-live="polite">
        <div className="wg-pulse-top">
          <span className="wg-pulse-brand"><span className="wg-pulse-brand-mark">W</span> WorkGuard 360</span>
          <span className="wg-pulse-time">{new Date(active.notice.created_at).toLocaleTimeString("en-IN", {hour:"2-digit",minute:"2-digit"})}</span>
          <button className="wg-pulse-close" aria-label="Dismiss alert" onClick={() => close(active.notice.id)} type="button">×</button>
        </div>
        <div className="wg-pulse-content">
          <div className="wg-pulse-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={styles[active.kind].path}/></svg></div>
          <div className="wg-pulse-details">
            <div className="wg-pulse-category">{styles[active.kind].label}</div>
            <h3>{active.notice.title}</h3>
            <p>{alertMessage(active.notice)}</p>
          </div>
        </div>
        <div className="wg-pulse-actions">
          <button type="button" className="wg-pulse-open" onClick={() => { close(active.notice.id); openRef.current(active.notice); }}>Open details <span aria-hidden="true">↗</span></button>
          <button type="button" className="wg-pulse-later" onClick={() => close(active.notice.id)}>Later</button>
          {queue.length > 1 && <span className="wg-pulse-queued">+{queue.length - 1} waiting</span>}
        </div>
        <div className="wg-pulse-progress" aria-hidden="true"><div /></div>
      </article>
    </aside>, document.body) : null;
  return { popup, setting };
}
