import { useReadIndex, fields } from "../utils/readUnread";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { authHeaders } from "../utils/auth";
import type { LoggedInUser } from "./Login";
import "./CompanyHolidayManager.css";

const API_URL = "/api/holidays";
interface CompanyHoliday { id: string; holiday_date: string; holiday_name: string; }
interface Props { user: LoggedInUser; }
type Filter = "all" | "upcoming" | "past";
const dateKey = (value: string) => String(value).slice(0, 10);
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const displayDate = (value: string) => new Date(`${dateKey(value)}T12:00:00`).toLocaleDateString("en-IN", { day:"numeric", month:"short", year:"numeric" });
const monthTitle = (year: number, month: number) => new Date(year,month,1).toLocaleDateString("en-IN", { month:"long", year:"numeric" });

export default function CompanyHolidayManager({ user }: Props) {
  const isAdmin = user.role === "admin";
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth());
  const [year, setYear] = useState(now.getFullYear());
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const reads=useReadIndex("holiday",holidays,h=>h.id,h=>fields(h,["id","holiday_name","holiday_date","updated_at","wg_read_version"]));
  const [connectTab, setConnectTab] = useState<"all" | "holidays" | "news">("all");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [holidayName, setHolidayName] = useState("");
  const [holidayDate, setHolidayDate] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CompanyHoliday | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API_URL, { headers: authHeaders() });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load holidays.");
      setHolidays(Array.isArray(data.holidays) ? data.holidays : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load holidays.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadHolidays(); }, [loadHolidays]);

  const ordered = useMemo(() => [...holidays].sort((a,b) => dateKey(a.holiday_date).localeCompare(dateKey(b.holiday_date))), [holidays]);
  const upcoming = ordered.filter(h => dateKey(h.holiday_date) >= todayKey());
  const thisMonth = ordered.filter(h => dateKey(h.holiday_date).startsWith(`${year}-${String(month+1).padStart(2,"0")}`));
  const visible = ordered.filter(h => {
    const date = dateKey(h.holiday_date);
    return h.holiday_name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === "all" || (filter === "upcoming" ? date >= todayKey() : date < todayKey()));
  });
  const selectedHolidays = ordered.filter(h => dateKey(h.holiday_date) === selectedDate);
  const firstWeekday = new Date(year,month,1).getDay();
  const daysInMonth = new Date(year,month+1,0).getDate();
  const cells = Array.from({ length: Math.ceil((firstWeekday+daysInMonth)/7)*7 }, (_,i) => i-firstWeekday+1);
  const calendarDate = (day: number) => `${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;

  function moveMonth(delta: number) { const next = new Date(year,month+delta,1); setYear(next.getFullYear()); setMonth(next.getMonth()); }
  function openCreate(date = selectedDate) { if (!isAdmin) return; setEditingId(null); setHolidayName(""); setHolidayDate(date); setError(""); setModalOpen(true); }
  function openEdit(holiday: CompanyHoliday) { if (!isAdmin) return; reads.markRead(holiday); setEditingId(holiday.id); setHolidayName(holiday.holiday_name); setHolidayDate(dateKey(holiday.holiday_date)); setError(""); setModalOpen(true); }
  async function saveHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!isAdmin || saving) return;
    if (!holidayName.trim() || !holidayDate) { setError("Enter a holiday name and date."); return; }
    setSaving(true); setError(""); setSuccess("");
    try {
      const response = await fetch(editingId ? `${API_URL}/${editingId}` : API_URL, {
        method: editingId ? "PUT" : "POST",
        headers: authHeaders({ "Content-Type":"application/json" }),
        body: JSON.stringify({ holiday_name: holidayName.trim(), holiday_date: holidayDate }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to save holiday.");
      setModalOpen(false); setSelectedDate(holidayDate);
      const [y,m] = holidayDate.split("-").map(Number); setYear(y); setMonth(m-1);
      setSuccess(editingId ? "Holiday updated successfully." : "Holiday added successfully.");
      await loadHolidays();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save holiday."); }
    finally { setSaving(false); }
  }
  async function confirmDelete() {
    if (!isAdmin || !deleteTarget || deleting) return;
    setDeleting(true); setError(""); setSuccess("");
    try {
      const response = await fetch(`${API_URL}/${deleteTarget.id}`, { method:"DELETE", headers:authHeaders() });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to delete holiday.");
      setDeleteTarget(null); setSuccess("Holiday deleted successfully."); await loadHolidays();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to delete holiday."); }
    finally { setDeleting(false); }
  }

  if (!isAdmin) {
    const next = upcoming[0];
    const date = next ? new Date(`${dateKey(next.holiday_date)}T12:00:00`) : null;
    const days = next ? Math.round((Date.parse(dateKey(next.holiday_date)) - Date.parse(todayKey())) / 86400000) : 0;
    return <section className="wgec" aria-label="Employee Connect">
      <header className="wgec-hero">
        <div><span className="wgec-kicker">WORKGUARD 360 · EMPLOYEE CONNECT</span><h2>Stay connected.</h2><p>Your company updates, holidays and important information.</p><small className="wgec-hub">Company information hub</small></div>
        <button type="button" className="wgec-refresh" onClick={() => void loadHolidays()} disabled={loading} aria-label="Refresh holidays">↻</button>
      </header>
      <nav className="wgec-tabs" aria-label="Filter updates">{([ ["all", "All updates"], ["holidays", "Holidays"], ["news", "Company news"] ] as const).map(([id,label]) => <button type="button" key={id} aria-pressed={connectTab === id} onClick={() => setConnectTab(id)}>{label}</button>)}</nav>
      {error && <p className="wgec-error" role="alert">{error}</p>}
      {connectTab !== "news" && <article className="wgec-feature">
        <div className="wgec-date"><small>{date ? date.toLocaleDateString("en-IN", {month:"short"}) : "DATE"}</small><strong>{date ? date.getDate() : "—"}</strong><small>{date ? date.toLocaleDateString("en-IN", {weekday:"short"}) : ""}</small></div>
        <div className="wgec-copy"><span className="wgec-kicker">NEXT COMPANY HOLIDAY</span><h3>{next?.holiday_name ?? (loading ? "Loading holidays…" : error ? "Holiday information unavailable" : "Not scheduled yet")}</h3><p>{next ? displayDate(next.holiday_date) : "Upcoming company holidays will appear here."}</p>{next && <strong className="wgec-countdown">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days remaining`}</strong>}</div><span className="wgec-spark" aria-hidden="true">✦</span>
      </article>}
      <div className="wgec-feed"><div className="wgec-feed-head"><h3>{connectTab === "holidays" ? "Upcoming holidays" : connectTab === "news" ? "Company news" : "Latest updates"}</h3><small>Company feed</small></div>
        {connectTab !== "news" && upcoming.map(h => <details className="wgec-entry" key={h.id} {...reads.attrs(h)} onToggle={e=>{if(e.currentTarget.open)reads.markRead(h);}}><summary><span className="wgec-symbol" aria-hidden="true">▦</span><span className="wgec-copy"><span className="wgec-kicker">COMPANY HOLIDAY</span><strong>{h.holiday_name}</strong><small>{displayDate(h.holiday_date)}</small><span className="wgec-more"/></span></summary><p className="wgec-detail">Scheduled company holiday on {displayDate(h.holiday_date)}.</p></details>)}
        {connectTab === "holidays" && !upcoming.length && <div className="wgec-empty">{loading ? "Loading holidays…" : error ? "Unable to load holidays." : "No upcoming holidays scheduled."}</div>}
        {connectTab !== "holidays" && <div className="wgec-empty">Company news is not connected yet.</div>}
      </div>
    </section>;
  }

  return <section className="wgh" aria-label="Company holidays">
    <header className="wgh-hero">
      <div><span className="wgh-eyebrow">WORKFORCE CALENDAR</span><h2>Company holidays</h2><p>Plan ahead, explore important dates and keep your team informed.</p></div>
      <div className="wgh-hero-actions"><button type="button" className="wgh-button wgh-button-light" onClick={() => void loadHolidays()} disabled={loading}>↻ {loading ? "Refreshing…" : "Refresh"}</button>{isAdmin && <button type="button" className="wgh-button wgh-button-primary" onClick={() => openCreate(todayKey())}>＋ Add holiday</button>}</div>
    </header>
    <div className="wgh-stats"><div className="wgh-stat"><span>Total holidays</span><strong>{holidays.length}</strong><small>Saved in company calendar</small></div><div className="wgh-stat"><span>Upcoming</span><strong>{upcoming.length}</strong><small>Today and beyond</small></div><div className="wgh-stat"><span>Selected month</span><strong>{thisMonth.length}</strong><small>{monthTitle(year,month)}</small></div><div className="wgh-stat wgh-stat-next"><span>Next holiday</span><strong className="wgh-next-name">{upcoming[0]?.holiday_name ?? "Not scheduled"}</strong><small>{upcoming[0] ? displayDate(upcoming[0].holiday_date) : "Add an upcoming holiday"}</small></div></div>
    {success && <div className="wgh-alert wgh-success" role="status">✓ {success}<button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message">×</button></div>}
    {error && <div className="wgh-alert wgh-error" role="alert">{error}<button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
    <div className="wgh-workspace">
      <div className="wgh-calendar-card">
        <div className="wgh-card-header"><div><h3>Holiday calendar</h3><p>Select a date to see its events</p></div><div className="wgh-month-controls"><button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button><strong>{monthTitle(year,month)}</strong><button type="button" aria-label="Next month" onClick={() => moveMonth(1)}>›</button><button type="button" className="wgh-today" onClick={() => { const d = new Date(); setYear(d.getFullYear()); setMonth(d.getMonth()); setSelectedDate(todayKey()); }}>Today</button></div></div>
        <div className="wgh-calendar" role="grid" aria-label={monthTitle(year,month)}>{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day => <div key={day} className="wgh-weekday" role="columnheader">{day}</div>)}{cells.map((day,index) => { if (day < 1 || day > daysInMonth) return <div className="wgh-day wgh-day-blank" key={`blank-${index}`} />; const date = calendarDate(day); const matches = ordered.filter(h => dateKey(h.holiday_date) === date); return <button type="button" role="gridcell" key={date} aria-label={`${displayDate(date)}${matches.length ? `, ${matches.length} holiday(s)` : ""}`} aria-selected={selectedDate === date} className={`wgh-day ${selectedDate === date ? "wgh-day-selected" : ""} ${date === todayKey() ? "wgh-day-today" : ""} ${matches.length ? "wgh-day-holiday" : ""}`} onClick={() => setSelectedDate(date)}><span>{day}</span>{matches.length > 0 && <span className="wgh-day-label" title={matches.map(h=>h.holiday_name).join(", ")}>{matches[0].holiday_name}</span>}{matches.length > 1 && <small>+{matches.length-1} more</small>}</button>; })}</div>
        <div className="wgh-calendar-footer"><span><i className="wgh-legend-dot"/> Company holiday</span><span><i className="wgh-legend-today"/> Today</span></div>
      </div>
      <aside className="wgh-side-card"><div className="wgh-side-top"><span className="wgh-side-eyebrow">SELECTED DATE</span><h3>{displayDate(selectedDate)}</h3><p>{selectedHolidays.length ? `${selectedHolidays.length} scheduled holiday${selectedHolidays.length > 1 ? "s" : ""}` : "No holidays scheduled"}</p></div><div className="wgh-selected-list">{selectedHolidays.length ? selectedHolidays.map(h => <div className="wgh-selected-item" key={h.id} {...reads.passive(h)}><span className="wgh-selected-icon">✦</span><div><strong>{h.holiday_name}</strong><small>Company holiday</small></div>{isAdmin && <button type="button" onClick={() => openEdit(h)} aria-label={`Edit ${h.holiday_name}`}>✎</button>}</div>) : <div className="wgh-side-empty"><span>☀</span><strong>A clear day</strong><p>Choose a highlighted date to view a holiday.</p></div>}</div>{isAdmin && <button type="button" className="wgh-side-add" onClick={() => openCreate(selectedDate)}>＋ Add holiday on this date</button>}</aside>
    </div>
    <div className="wgh-list-card"><div className="wgh-card-header wgh-list-header"><div><h3>Holiday directory <span className="wgh-count">{visible.length}</span></h3><p>Search and manage all scheduled holidays</p></div><div className="wgh-list-tools"><input type="search" aria-label="Search holidays" placeholder="Search holidays…" value={query} onChange={e => setQuery(e.target.value)}/><select aria-label="Filter holidays" value={filter} onChange={e => setFilter(e.target.value as Filter)}><option value="all">All dates</option><option value="upcoming">Upcoming</option><option value="past">Past</option></select></div></div>
      {loading && !holidays.length ? <div className="wgh-list-empty">Loading holidays…</div> : !visible.length ? <div className="wgh-list-empty"><span>▦</span><h4>{holidays.length ? "No matching holidays" : "Your calendar is ready"}</h4><p>{holidays.length ? "Try a different search or filter." : "Company holidays will appear here once added."}</p>{isAdmin && !holidays.length && <button type="button" className="wgh-button wgh-button-primary" onClick={() => openCreate(todayKey())}>Add first holiday</button>}</div> : <div className="wgh-list">{visible.map(h => <div className="wgh-list-row" key={h.id} {...reads.passive(h)}><div className="wgh-date-tile"><strong>{new Date(`${dateKey(h.holiday_date)}T12:00:00`).getDate()}</strong><small>{new Date(`${dateKey(h.holiday_date)}T12:00:00`).toLocaleDateString("en-IN",{month:"short"})}</small></div><div className="wgh-list-info"><strong>{h.holiday_name}</strong><small>{displayDate(h.holiday_date)}</small></div><span className={`wgh-status ${dateKey(h.holiday_date) >= todayKey() ? "wgh-status-upcoming" : ""}`}>{dateKey(h.holiday_date) >= todayKey() ? "Upcoming" : "Past"}</span>{isAdmin && <div className="wgh-row-actions"><button type="button" onClick={() => openEdit(h)}>Edit</button><button type="button" className="wgh-danger-text" onClick={() => { setError(""); setDeleteTarget(h); }}>Delete</button></div>}</div>)}</div>}
    </div>
    {modalOpen && <div className="wgh-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setModalOpen(false); }}><div className="wgh-dialog" role="dialog" aria-modal="true" aria-labelledby="wgh-form-title"><div className="wgh-dialog-head"><div><span className="wgh-eyebrow">COMPANY CALENDAR</span><h3 id="wgh-form-title">{editingId ? "Edit holiday" : "Add company holiday"}</h3><p>Keep your workforce informed about important dates.</p></div><button type="button" onClick={() => setModalOpen(false)} disabled={saving} aria-label="Close">×</button></div><form onSubmit={saveHoliday}><label htmlFor="wgh-name">Holiday name <span>*</span></label><input id="wgh-name" autoFocus required maxLength={150} placeholder="e.g. Diwali" value={holidayName} onChange={e => setHolidayName(e.target.value)}/><label htmlFor="wgh-date">Holiday date <span>*</span></label><input id="wgh-date" type="date" required value={holidayDate} onChange={e => setHolidayDate(e.target.value)}/>{error && <p className="wgh-dialog-error" role="alert">{error}</p>}<div className="wgh-dialog-actions"><button type="button" className="wgh-button wgh-button-light" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</button><button type="submit" className="wgh-button wgh-button-primary" disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Add holiday"}</button></div></form></div></div>}
    {deleteTarget && <div className="wgh-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !deleting) setDeleteTarget(null); }}><div className="wgh-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wgh-delete-title"><div className="wgh-dialog-head"><div><span className="wgh-eyebrow">CONFIRM REMOVAL</span><h3 id="wgh-delete-title">Delete holiday?</h3><p>Remove <strong>{deleteTarget.holiday_name}</strong> from the company calendar? This cannot be undone.</p></div></div><div className="wgh-dialog-actions"><button type="button" className="wgh-button wgh-button-light" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button><button type="button" className="wgh-button wgh-button-danger" onClick={() => void confirmDelete()} disabled={deleting}>{deleting ? "Deleting…" : "Delete holiday"}</button></div></div></div>}
  </section>;
}