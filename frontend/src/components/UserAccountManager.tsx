import { useReadIndex, fields } from "../utils/readUnread";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Employee } from "../types/employee";
import { authHeaders } from "../utils/auth";
import "./UserAccountManager.css";

const API_URL = "/api/auth/users";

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

type DialogState =
  | { type: "delete"; account: UserAccount }
  | { type: "reset"; account: UserAccount }
  | null;

function Icon({ name, size = 18 }: { name: "shield" | "user-plus" | "users" | "check" | "pause" | "dots" | "search" | "close" | "eye" | "eye-off" | "refresh" | "key" | "trash"; size?: number }) {
  const paths: Record<string, ReactNode> = {
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    "user-plus": <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m-3-3h6"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    pause: <><rect x="5" y="4" width="14" height="16" rx="2"/><path d="M10 9v6m4-6v6"/></>,
    dots: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    close: <path d="M18 6 6 18M6 6l12 12"/>,
    eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    "eye-off": <><path d="m3 3 18 18M10.6 5.1A11 11 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.2 3.8M6.3 6.3C3.5 8.3 2 12 2 12s3.6 7 10 7a10.7 10.7 0 0 0 4.2-.9"/></>,
    refresh: <><path d="M20 11a8 8 0 0 0-14-5L4 8m0-4v4h4M4 13a8 8 0 0 0 14 5l2-2m0 4v-4h-4"/></>,
    key: <><circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 9-9L23 5l-3 3 2 2-3 3-2-2"/></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m5 4v7m4-7v7"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function UserAccountManager({ employees }: Props) {
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const reads=useReadIndex("account",accounts,a=>a.id,a=>fields(a,["id","username","role","employee_id","is_active","updated_at","wg_read_version"]));
  const [employeeId, setEmployeeId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [confirmText, setConfirmText] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);

  const fetchAccounts = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try {
      const response = await fetch(API_URL, { headers: authHeaders() });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load accounts.");
      setAccounts(data.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load accounts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchAccounts(true); }, [fetchAccounts]);

  useEffect(() => {
    if (!dialog) return;
    dialogCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyAccountId) closeDialog();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialog, busyAccountId]);

  useEffect(() => {
    if (!openMenuId) return;
    const onOutside = (event: MouseEvent) => {
      if (!(event.target as Element).closest(".wg-ua-menu-wrap")) setOpenMenuId(null);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [openMenuId]);

  const employeeMap = useMemo(() => new Map(employees.map(e => [e.id, e])), [employees]);
  const employeesWithoutAccounts = useMemo(() => {
    const linked = new Set(accounts.map(a => a.employee_id));
    return employees.filter(e => !linked.has(e.id));
  }, [employees, accounts]);
  const activeCount = accounts.filter(a => a.is_active).length;
  const inactiveCount = accounts.length - activeCount;
  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(a => {
      const e = employeeMap.get(a.employee_id);
      const name = e ? `${e.first_name} ${e.last_name ?? ""}` : "Employee not found";
      const matchesSearch = `${name} ${a.username} ${e?.employee_code ?? ""}`.toLowerCase().includes(q);
      const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? a.is_active : !a.is_active);
      return matchesSearch && matchesStatus;
    });
  }, [accounts, employeeMap, search, statusFilter]);

  function employeeName(account: UserAccount) {
    const e = employeeMap.get(account.employee_id);
    return e ? `${e.first_name} ${e.last_name ?? ""}`.trim() : "Employee not found";
  }
  function initials(name: string) {
    return name.split(/\s+/).slice(0, 2).map(s => s.charAt(0)).join("").toUpperCase() || "?";
  }
  function clearNotice() { setError(""); setSuccess(""); }
  function closeDialog() {
    if (busyAccountId) return;
    setDialog(null); setConfirmText(""); setResetPassword(""); setShowResetPassword(false);
  }
  function showDialog(type: "delete" | "reset", account: UserAccount) {
    clearNotice(); setOpenMenuId(null); setConfirmText(""); setResetPassword("");
    setShowResetPassword(false); setDialog({ type, account });
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); clearNotice();
    if (!employeeId || !username.trim() || password.length < 6) {
      setError("Select an employee, enter a username and use a password of at least 6 characters.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(API_URL, {
        method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ employeeId, username: username.trim(), password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Account creation failed.");
      setEmployeeId(""); setUsername(""); setPassword("");
      await fetchAccounts();
      setSuccess("Employee login account created successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account creation failed.");
    } finally { setSaving(false); }
  }

  async function handleStatusChange(account: UserAccount) {
    clearNotice(); setOpenMenuId(null); setBusyAccountId(account.id);
    try {
      const response = await fetch(`${API_URL}/${account.id}/status`, {
        method: "PATCH", headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ isActive: !account.is_active }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to update account.");
      await fetchAccounts();
      setSuccess(data.message || "Account status updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update account.");
    } finally { setBusyAccountId(null); }
  }

  async function handleDeleteAccount() {
    if (!dialog || dialog.type !== "delete" || confirmText !== "DELETE" || busyAccountId) return;
    const account = dialog.account;
    clearNotice(); setBusyAccountId(account.id);
    try {
      const response = await fetch(`${API_URL}/${account.id}`, {
        method: "DELETE", headers: authHeaders(),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to delete account.");
      setDialog(null); setConfirmText("");
      await fetchAccounts();
      setSuccess(data.message || "Login account deleted successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete account.");
    } finally { setBusyAccountId(null); }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog.type !== "reset" || busyAccountId) return;
    if (resetPassword.length < 6) { setError("New password must contain at least 6 characters."); return; }
    const account = dialog.account;
    clearNotice(); setBusyAccountId(account.id);
    try {
      const response = await fetch(`${API_URL}/${account.id}/reset-password`, {
        method: "PATCH", headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Password reset failed.");
      setDialog(null); setResetPassword("");
      setSuccess(`Password reset successfully for ${account.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    } finally { setBusyAccountId(null); }
  }

  return (
    <section className="wg-ua">
      <div className="wg-ua-heading">
        <div>
          <div className="wg-ua-eyebrow">ADMINISTRATION / ACCESS CONTROL</div>
          <h2>User Accounts</h2>
          <p>Manage employee access and security</p>
        </div>
        <span className="wg-ua-heading-icon"><Icon name="shield" size={23}/></span>
      </div>

      <div className="wg-ua-stats" aria-label="Account summary">
        <div className="wg-ua-stat"><span>Total Accounts</span><strong>{String(accounts.length).padStart(2, "0")}</strong><i className="wg-ua-stat-line wg-ua-line-blue"/></div>
        <div className="wg-ua-stat"><span>Active</span><strong>{String(activeCount).padStart(2, "0")}</strong><i className="wg-ua-stat-line wg-ua-line-green"/></div>
        <div className="wg-ua-stat"><span>Inactive</span><strong>{String(inactiveCount).padStart(2, "0")}</strong><i className="wg-ua-stat-line wg-ua-line-gray"/></div>
      </div>

      {error && <div className="wg-ua-alert wg-ua-alert-error" role="alert">{error}<button type="button" onClick={() => setError("")} aria-label="Dismiss error"><Icon name="close" size={15}/></button></div>}
      {success && <div className="wg-ua-alert wg-ua-alert-success" role="status">{success}<button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message"><Icon name="close" size={15}/></button></div>}

      <div className="wg-ua-card">
        <div className="wg-ua-card-title"><h3>Create Employee Account</h3><Icon name="user-plus" size={21}/></div>
        <form onSubmit={handleCreate} className="wg-ua-create-form">
          <div className="wg-ua-field">
            <label htmlFor="wg-ua-employee">Employee</label>
            <select id="wg-ua-employee" value={employeeId} onChange={e => setEmployeeId(e.target.value)} disabled={saving || loading || employeesWithoutAccounts.length === 0} required>
              <option value="">Select an employee</option>
              {employeesWithoutAccounts.map(e => <option key={e.id} value={e.id}>{e.employee_code} — {e.first_name} {e.last_name ?? ""}</option>)}
            </select>
          </div>
          <div className="wg-ua-form-row">
            <div className="wg-ua-field"><label htmlFor="wg-ua-username">Username</label><input id="wg-ua-username" value={username} onChange={e => setUsername(e.target.value)} placeholder="Username" autoComplete="off" disabled={saving} required/></div>
            <div className="wg-ua-field"><label htmlFor="wg-ua-password">Temporary Password</label><div className="wg-ua-password-field"><input id="wg-ua-password" type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimum 6 characters" minLength={6} autoComplete="new-password" disabled={saving} required/><button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Hide password" : "Show password"}><Icon name={showPassword ? "eye-off" : "eye"}/></button></div></div>
          </div>
          <button className="wg-ua-primary" type="submit" disabled={saving || loading || employeesWithoutAccounts.length === 0}>{saving ? "Creating account..." : "Create Login Account"}</button>
          {!loading && employeesWithoutAccounts.length === 0 && <p className="wg-ua-help">All available employees already have login accounts.</p>}
        </form>
      </div>

      <div className="wg-ua-card wg-ua-list-card">
        <div className="wg-ua-list-title"><h3>Existing Login Accounts</h3><span>{accounts.length} {accounts.length === 1 ? "account" : "accounts"}</span></div>
        <div className="wg-ua-filters">
          <label className="wg-ua-search"><Icon name="search" size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or username" aria-label="Search accounts"/></label>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as "all" | "active" | "inactive")} aria-label="Filter accounts by status"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <button className="wg-ua-refresh" type="button" onClick={() => { clearNotice(); void fetchAccounts(true); }} disabled={loading} title="Refresh accounts" aria-label="Refresh accounts"><Icon name="refresh" size={17}/></button>
        </div>
        {loading ? <div className="wg-ua-empty" role="status">Loading accounts...</div> : filteredAccounts.length === 0 ? <div className="wg-ua-empty">{accounts.length === 0 ? "No employee login accounts have been created yet." : "No accounts match your search or filter."}</div> : (
          <div className="wg-ua-account-list">
            {filteredAccounts.map(account => {
              const name = employeeName(account);
              return <div className="wg-ua-account" key={account.id} {...reads.passive(account)}>
                <div className="wg-ua-person"><span className="wg-ua-avatar">{initials(name)}</span><div><strong>{name}</strong><small>@{account.username}</small></div></div>
                <span className={`wg-ua-status ${account.is_active ? "wg-ua-active" : "wg-ua-inactive"}`}>{account.is_active ? "Active" : "Inactive"}</span>
                <div className="wg-ua-menu-wrap">
                  <button type="button" className="wg-ua-menu-trigger" aria-label={`Actions for ${account.username}`} aria-expanded={openMenuId === account.id} aria-haspopup="menu" disabled={busyAccountId !== null} onClick={() => setOpenMenuId(id => id === account.id ? null : account.id)}><Icon name="dots" size={20}/></button>
                  {openMenuId === account.id && <div className="wg-ua-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => void handleStatusChange(account)}><Icon name={account.is_active ? "pause" : "check"} size={16}/>{account.is_active ? "Deactivate" : "Activate"}</button>
                    <button type="button" role="menuitem" onClick={() => showDialog("reset", account)}><Icon name="key" size={16}/>Reset Password</button>
                    <button type="button" role="menuitem" className="wg-ua-menu-danger" onClick={() => showDialog("delete", account)}><Icon name="trash" size={16}/>Delete Account</button>
                  </div>}
                </div>
              </div>;
            })}
          </div>
        )}
        <div className="wg-ua-list-footer">Showing {filteredAccounts.length} of {accounts.length} accounts</div>
      </div>

      {dialog && <div className="wg-ua-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeDialog(); }}>
        <section className="wg-ua-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wg-ua-dialog-title" aria-describedby="wg-ua-dialog-description">
          <div className="wg-ua-dialog-head"><span className={`wg-ua-dialog-icon ${dialog.type === "delete" ? "wg-ua-dialog-danger" : ""}`}><Icon name={dialog.type === "delete" ? "trash" : "key"} size={22}/></span><button ref={dialogCloseRef} type="button" onClick={closeDialog} disabled={busyAccountId !== null} aria-label="Close dialog"><Icon name="close" size={19}/></button></div>
          <h3 id="wg-ua-dialog-title">{dialog.type === "delete" ? "Delete login account?" : "Reset account password"}</h3>
          <p id="wg-ua-dialog-description">{dialog.type === "delete" ? "This permanently removes the login account. The employee profile and attendance records will be kept." : "Set a new password for this employee login account."}</p>
          <div className="wg-ua-dialog-person"><span className="wg-ua-avatar">{initials(employeeName(dialog.account))}</span><div><strong>{employeeName(dialog.account)}</strong><small>@{dialog.account.username}</small></div></div>
          {dialog.type === "delete" ? <>
            <label htmlFor="wg-ua-delete-confirm">Type <strong>DELETE</strong> to confirm</label>
            <input id="wg-ua-delete-confirm" autoComplete="off" placeholder="DELETE" value={confirmText} onChange={e => setConfirmText(e.target.value)} disabled={busyAccountId !== null}/>
            <div className="wg-ua-dialog-actions"><button type="button" className="wg-ua-cancel" onClick={closeDialog} disabled={busyAccountId !== null}>Cancel</button><button type="button" className="wg-ua-delete-confirm" onClick={() => void handleDeleteAccount()} disabled={confirmText !== "DELETE" || busyAccountId !== null}>{busyAccountId ? "Deleting..." : "Delete Account"}</button></div>
          </> : <form onSubmit={e => void handleResetPassword(e)}>
            <label htmlFor="wg-ua-reset-password">New password (at least 6 characters)</label>
            <div className="wg-ua-password-field"><input id="wg-ua-reset-password" type={showResetPassword ? "text" : "password"} value={resetPassword} onChange={e => setResetPassword(e.target.value)} minLength={6} autoComplete="new-password" placeholder="New password" disabled={busyAccountId !== null} required/><button type="button" onClick={() => setShowResetPassword(v => !v)} aria-label={showResetPassword ? "Hide password" : "Show password"}><Icon name={showResetPassword ? "eye-off" : "eye"}/></button></div>
            <div className="wg-ua-dialog-actions"><button type="button" className="wg-ua-cancel" onClick={closeDialog} disabled={busyAccountId !== null}>Cancel</button><button type="submit" className="wg-ua-primary" disabled={resetPassword.length < 6 || busyAccountId !== null}>{busyAccountId ? "Resetting..." : "Reset Password"}</button></div>
          </form>}
          {error && <p className="wg-ua-dialog-error" role="alert">{error}</p>}
        </section>
      </div>}
    </section>
  );
}
