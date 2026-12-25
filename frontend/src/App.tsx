















import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, CSSProperties } from "react";

import NotificationCenter from "./components/NotificationCenter";
import { Users, Zap, CalendarDays, UserCheck, UserX, Clock, CalendarCheck, FileText, BarChart3, ChevronRight } from "lucide-react";
import EmployeeForm from "./components/EmployeeForm";
import EmployeeTable from "./components/EmployeeTable";
import SearchableSelect from "./components/SearchableSelect";
import AttendanceCalendar from "./components/AttendanceCalendar";
import LeaveManagement from "./components/LeaveManagement";
import CompanyHolidayManager from "./components/CompanyHolidayManager";
import UserAccountManager from "./components/UserAccountManager";
import AccountProfile from "./components/AccountProfile";
import Employment from "./components/Employment";
import Settings from "./components/Settings";
import EmployeeDashboard from "./components/EmployeeDashboard";
import EmployeeProductionStudio from "./components/EmployeeProductionStudio";
import ProductionIntelligence from "./components/ProductionIntelligence";
import DailyReportWorkspace from "./components/DailyReportWorkspace";
import PreOrderManagement from "./components/PreOrderManagement";

import FiveSManagement from "./components/FiveSManagement";

import Login from "./components/Login";
import type { LoggedInUser } from "./components/Login";

import { authHeaders, clearAuth, getSavedUser, getToken, saveAuth } from "./utils/auth";

import { createEmptyForm } from "./types/employee";
import type {
  Employee,
  EmployeeFormData,
  EmployeesResponse,
  EmploymentStatus,
} from "./types/employee";

import "./App.css";
import "./WorkGuardModern.css";
import "./ProductionNavigation.css";
import "./AccountMenuUpgrade.css";
import "./ReferenceUI.css";

const API_URL = "/api/employees";

const productionDepartments = [
  ["overview", "Production Controller", "◈"],
  ["orders", "My Orders", "▤"],
  ["sales", "Sales", "↗"],
  ["design", "Artwork", "✎"],
  ["sampling", "Sample & Approval", "◇"],
  ["planning", "Planning", "▤"],
  ["procurement", "Purchase & Materials", "▣"],
  ["printing", "Printing", "▧"],
  ["finishing", "In-House", "✂"],
  ["quality", "Quality Checking", "✓"],
  ["dispatch", "Packing & Delivery", "▰"],
  ["accounts", "Accounts", "▥"],
];

const sidebarIcons: Record<string, string> = {
  "pre-order": "M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h5",
  "employees": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-4 M16 3a4 4 0 0 1 0 8",
  "attendance": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 2",
  "leave": "M3 5h18v16H3z M3 10h18 M7 2v6 M17 2v6 M8 15h3 M14 15h3",
  "fiveS": "M12 2l9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M8 12l3 3 5-6",
  "holidays": "M3 9v6h4l12 5V4L7 9z M7 15l2 6",
  "production": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "production-sales": "M3 18l7-7 4 4 7-9 M15 6h6v6",
  "production-design": "M12 3l9 9-9 9-9-9z M12 3v9l-9 0 M12 12l9 0 M12 12v9",
  "production-sampling": "M9 3h6 M10 3v7l-6 9a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3 M7 15h10",
  "production-planning": "M5 5h14v16H5z M9 3h6v4H9z M9 11h6 M9 15h6",
  "production-procurement": "M2 3h3l3 13h11l3-10H6 M9 21h.01 M18 21h.01",
  "production-printing": "M6 8V3h12v5 M6 17H3V9h18v8h-3 M6 14h12v7H6z M17 11h1",
  "production-finishing": "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M8 8l13 13 M8 16L21 3",
  "production-quality": "M12 2l9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M8 12l3 3 5-6",
  "production-dispatch": "M2 5h12v13H2z M14 9h4l4 5v4h-8 M7 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  "production-accounts": "M5 3h14v18H5z M8 7h8 M8 11h1 M15 11h1 M8 15h1 M15 15h1 M8 18h1 M15 18h1",
  "accounts": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2 M17 4l2 2 3-3",
  "profile": "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M5 19a7 7 0 0 1 14 0",
  "employment": "M3 7h18v14H3z M8 7V3h8v4 M3 12h18 M10 12v3h4v-3",
  "settings": "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2"
};

function SidebarIcon({ id }: { id: string }) {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={sidebarIcons[id] || sidebarIcons.production} /></svg>;
}

function App() {
  const [token, setToken] = useState<string | null>(() => getToken());

  const [user, setUser] = useState<LoggedInUser | null>(
    () => getSavedUser<LoggedInUser>()
  );

  const [regularizationTarget, setRegularizationTarget] = useState<{version:number; message:string} | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [apiConnected, setApiConnected] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] =
    useState<EmployeeFormData>(createEmptyForm());

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("All");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  
const [activePage, setActivePage] = useState(() => {
  if (window.location.pathname.startsWith("/production/orders"))
    return "production-orders";

  if (new URLSearchParams(window.location.search)
    .get("workspace") === "master-library")
    return "pre-order";

  return "dashboard";
});

  const [preOrderTarget, setPreOrderTarget] = useState<{kind: "artwork" | "sample"; id: string} | null>(null);
  const [preOrderVersion, setPreOrderVersion] = useState(0);
  const [jobTarget, setJobTarget] = useState<{orderId: string | null; taskId: string | null; taken: boolean; version: number} | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

const accountRef = useRef<HTMLDivElement>(null);
const accountButton = useRef<HTMLButtonElement>(null);

useEffect(() => {
  if (!accountOpen) return;

  const outside = (event: PointerEvent) => {
    if (!accountRef.current?.contains(event.target as Node)) {
      setAccountOpen(false);
    }
  };

  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      setAccountOpen(false);
      accountButton.current?.focus();
    }
  };

  document.addEventListener("pointerdown", outside);
  document.addEventListener("keydown", escape);

  return () => {
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("keydown", escape);
  };
}, [accountOpen]);

useEffect(() => {
  setAccountOpen(false);
}, [activePage, sidebarCollapsed, token]);
  const [productionExpanded, setProductionExpanded] = useState(true);
  const [navQuery, setNavQuery] = useState("");
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setSidebarCollapsed(false);
        requestAnimationFrame(() => document.getElementById("wg-nav-search")?.focus());
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // The root URL is always the login screen, even with a saved session.
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const syncPath = () => {
      const path = window.location.pathname;
      setPathname(path);
      if (path.startsWith("/production/orders")) setActivePage("production-orders");
      else if (path === "/dashboard") setActivePage(previous => previous === "production-orders" ? "dashboard" : previous);
    };
    window.addEventListener("popstate", syncPath);
    return () => window.removeEventListener("popstate", syncPath);
  }, []);

  const isAdmin = user?.role === "admin";
  useEffect(() => {
    if (!isAdmin || pathname === "/") return;
    if (activePage === "production-orders" && !pathname.startsWith("/production/orders")) {
      window.history.pushState({}, "", "/production/orders"); setPathname("/production/orders");
    } else if (activePage !== "production-orders" && pathname.startsWith("/production/orders")) {
      window.history.pushState({}, "", "/dashboard"); setPathname("/dashboard");
    }
  }, [activePage, pathname, isAdmin]);


  const handleLogin = (newToken: string, loggedInUser: LoggedInUser) => {
    saveAuth(newToken, loggedInUser);
    setToken(newToken);
    setUser(loggedInUser);
    window.history.pushState({}, "", "/dashboard");
    setPathname("/dashboard");
    
    setJobTarget(null); setActivePage("dashboard");
    setLoading(true);
    setError("");
  };

  const handleLogout = () => {
    clearAuth();
    setToken(null);
    setUser(null);
    window.history.replaceState({}, "", "/");
    setPathname("/");
    setEmployees([]);
    setLoading(false);
    setShowForm(false);
    setEditingId(null);
    setError("");
    setSuccess("");
    
    setJobTarget(null); setActivePage("dashboard");
  };

  const fetchEmployees = useCallback(async () => {
    if (!token) {
      setEmployees([]);
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(API_URL, {
        headers: authHeaders(),
      });

      if (response.status === 401 || response.status === 403) {
        handleLogout();
        return;
      }

      const data: EmployeesResponse = await response.json();

      if (!response.ok) {
        throw new Error("Unable to fetch employees.");
      }

      setEmployees(data.employees ?? []);
      setApiConnected(true);
      setError("");
    } catch {
      setApiConnected(false);
      setError("Unable to load employees. Check the backend.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token && user) {
      void fetchEmployees();
    } else {
      setLoading(false);
    }
  }, [token, user, fetchEmployees]);

  const departments = useMemo(() => {
    const uniqueDepartments = Array.from(
      new Set(
        employees
          .map((employee) => employee.department?.trim())
          .filter((department): department is string =>
            Boolean(department)
          )
      )
    ).sort((a, b) => a.localeCompare(b));

    return ["All", ...uniqueDepartments];
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return employees.filter((employee) => {
      const searchableText = [
        employee.employee_code,
        employee.first_name,
        employee.last_name,
        employee.email,
        employee.department,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch =
        !query || searchableText.includes(query);

      const matchesDepartment =
        selectedDepartment === "All" ||
        employee.department?.trim() === selectedDepartment;

      return matchesSearch && matchesDepartment;
    });
  }, [employees, searchTerm, selectedDepartment]);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  function handleEdit(employee: Employee) {
    if (!isAdmin) return;

    setEditingId(employee.id);

    setForm({
      employee_code: employee.employee_code ?? "",
      first_name: employee.first_name ?? "",
      last_name: employee.last_name ?? "",
      email: employee.email ?? "",
      phone: employee.phone ?? "",
      department: employee.department ?? "",
      job_title: employee.job_title ?? "",
      date_of_joining: employee.date_of_joining
        ? String(employee.date_of_joining).slice(0, 10)
        : "",
    });

    setShowForm(true);
    setError("");
    setSuccess("");
  }

  function handleCancel() {
    setShowForm(false);
    setEditingId(null);
    setForm(createEmptyForm());
    setError("");
    setSuccess("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!isAdmin) return;

    setSaving(true);
    setError("");
    setSuccess("");

    const isEditing = editingId !== null;
    const url = isEditing ? `${API_URL}/${editingId}` : API_URL;

    try {
      const response = await fetch(url, {
        method: isEditing ? "PUT" : "POST",
        headers: authHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify(form),
      });

      const data: { message?: string } = await response.json();

      if (response.status === 401) {
        handleLogout();
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.message ||
            (isEditing
              ? "Failed to update employee."
              : "Failed to add employee.")
        );
      }

      setSuccess(
        isEditing
          ? "Employee updated successfully!"
          : "Employee added successfully!"
      );

      handleCancel();
      await fetchEmployees();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "The operation failed."
      );
    } finally {
      setSaving(false);
    }
  }

async function handleDelete(id: string): Promise<void> {
  if (!isAdmin) throw new Error("Admin access required.");
  setError("");
  setSuccess("");
  try {
    const response = await fetch(`${API_URL}/${id}`, {
      method: "DELETE",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation: "DELETE" }),
    });
    const data: { message?: string } = await response.json();
    if (response.status === 401) { handleLogout(); throw new Error("Session expired."); }
    if (!response.ok) throw new Error(data.message || "Failed to delete employee.");
    if (editingId === id) handleCancel();
    setSuccess("Employee and linked records permanently deleted.");
    await fetchEmployees();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete employee.";
    setError(message);
    throw err; // Keep modal open on failure
  }
}


  async function handleStatusChange(
    id: string,
    status: EmploymentStatus
  ) {
    if (!isAdmin) return;

    setError("");
    setSuccess("");

    try {
      const response = await fetch(`${API_URL}/${id}/status`, {
        method: "PATCH",
        headers: authHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          employment_status: status,
        }),
      });

      const data: {
        message?: string;
        employee?: Employee;
      } = await response.json();

      if (response.status === 401) {
        handleLogout();
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.message || "Failed to update employee status."
        );
      }

      if (data.employee) {
        setEmployees((previous) =>
          previous.map((employee) =>
            employee.id === id ? data.employee! : employee
          )
        );
      } else {
        await fetchEmployees();
      }

      const statusLabel = {
        active: "Active",
        on_leave: "On Leave",
        inactive: "Inactive",
      }[status];

      setSuccess(`Employee status changed to ${statusLabel}.`);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update employee status."
      );

      await fetchEmployees();
    }
  }

  function toggleForm() {
    if (showForm) {
      handleCancel();
    } else {
      setForm(createEmptyForm());
      setEditingId(null);
      setShowForm(true);
      setError("");
      setSuccess("");
    }
  }

  const [todayAttendance, setTodayAttendance] = useState<{employee_id: string; status: string}[] | null>(null);
  useEffect(() => {
    setTodayAttendance(null);
    if (!token || !isAdmin || activePage !== "dashboard" || pathname === "/") return;
    const controller = new AbortController();
    let busy = false;
    const refresh = async () => {
      if (busy || controller.signal.aborted) return;
      busy = true;
      try {
        const response = await fetch("/api/attendance", {headers: authHeaders(), signal: controller.signal});
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.attendance)) throw new Error("Attendance unavailable");
        if (!controller.signal.aborted) setTodayAttendance(data.attendance);
      } catch {
        if (!controller.signal.aborted) setTodayAttendance(null);
      } finally { busy = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [token, isAdmin, activePage, pathname]);

  const attendanceCount = (status: string) => todayAttendance === null || loading || !apiConnected ? null : new Set(todayAttendance.filter(record => record.status === status && employees.some(employee => employee.id === record.employee_id && employee.employment_status !== "inactive")).map(record => record.employee_id)).size;

  // Visiting "/" always displays Login; protected pages require a session.
  if (pathname === "/" || !token || !user) {
    return <Login onLogin={handleLogin} />;
  }

  const navigation = [
    
    ...(!isAdmin ? [{id:"dashboard",label:"Dashboard",icon:"◈",group:"WORKSPACE"}] : []),
    { id: "attendance", label: "Attendance", icon: "◷", group: "WORKSPACE" },
    { id: "fiveS", label: isAdmin ? "Task Planner" : "My Jobs", icon: "✦", group: "WORKSPACE" },
    { id: "holidays", label: "Announcements", icon: "▣", group: "WORKSPACE" },
    ...(isAdmin ? [{ id: "daily-report", label: "WorkLog", icon: "▤", group: "WORKSPACE" }] : []),
    { id: "pre-order", label: "Artwork & Sampling", icon: "◇", group: "" },
    ...(isAdmin ? productionDepartments.map(([id, label, icon]) => ({
      id: id === "overview" ? "production" : `production-${id}`,
      label, icon, group: "PRODUCTION MANAGEMENT",
    })) : [{id:"my-production",label:"Production",icon:"◈",group:"PRODUCTION MANAGEMENT"}]),
    ...(isAdmin ? [{ id: "employees", label: "Employees", icon: "♙", group: "ADMINISTRATION" }] : []),
    ...(isAdmin ? [{ id: "accounts", label: "User Accounts", icon: "♧", group: "ADMINISTRATION" }] : []),
   
  ];

  const visibleNavigation = navigation.filter(item => `${item.label} ${item.group}`.toLowerCase().includes(navQuery.trim().toLowerCase()));
  const pageTitles: Record<string, { title: string; description: string }> = {
    "pre-order": { title: "Pre-Order Management", description: "Customer requests, artwork revisions and approvals." },
    "daily-report": {title:"Daily Report",description:"Department activity and daily responsibilities."},
    "my-production": {title:"My Production Workspace",description:"Your authorized production jobs and department queue."},
    dashboard: { title: "Overview", description: "Your workforce, production and operations at a glance." },
  production: {
  title: "Production Intelligence",
  description: "Monitor orders, manage workflows and track production operations.",
},
fiveS: {
  title: isAdmin ? "Task Planner" : "My Jobs",
  description: "Assign, complete and verify workplace responsibilities.",
},

    employees: { title: "Employee Directory", description: "Manage your people, teams and employment details." },
    attendance: { title: "Attendance", description: "Daily attendance, work hours and attendance reports." },
    leave: {
  title: "Paid Time Off",
  description: "Apply for leave and manage paid time off.",
},
    holidays: { title: "Announcements", description: "Company announcements and important dates." },
    accounts: { title: "User Accounts", description: "Manage employee access to WorkGuard 360." },
    profile: { title: "My Profile", description: "Your personal and contact information." },
    employment: { title: "Employment", description: "Your employment information and work details." },
    settings: { title: "Settings", description: "Manage your account settings and password." },
  };

  const selectedProduction = activePage.startsWith("production-")
    ? productionDepartments.find(([id]) => id !== "overview" && activePage === `production-${id}`)
    : undefined;
  const activeMeta = selectedProduction
    ? { title: selectedProduction[1], description: "Production department workspace" }
    : pageTitles[activePage] ?? pageTitles.dashboard;
  const activeEmployees = employees.filter((employee) => employee.employment_status === "active").length;
  const onLeaveEmployees = employees.filter((employee) => employee.employment_status === "on_leave").length;
  const inactiveEmployees = employees.filter((employee) => employee.employment_status === "inactive").length;

  return (
    <div className={`wg-layout wg-reference ${activePage === "dashboard" && isAdmin ? "wg-reference-dashboard" : ""} ${sidebarCollapsed ? "wg-sidebar-collapsed" : ""}`}>
      <aside className="wg-sidebar">
        <div className="wg-brand">
          <div className="wg-brand-mark"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/><path d="m9 12 2 2 4-5"/></svg></div>
          <div className="wg-brand-copy">
            <strong>WorkGuard <span>360</span></strong>
            <small>ENTERPRISE OPERATING SYSTEM</small>
          </div>
          <button className="wg-collapse-button" type="button" onClick={() => setSidebarCollapsed(value => !value)} aria-label="Toggle sidebar" aria-expanded={!sidebarCollapsed}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d={sidebarCollapsed ? "m13 9 3 3-3 3" : "m16 9-3 3 3 3"}/></svg>
          </button>
        </div>

       
        <div className="wg-command-search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
          <input id="wg-nav-search" aria-label="Search navigation" placeholder="Find a workspace…" value={navQuery} onChange={e => setNavQuery(e.target.value)} onKeyDown={e => { if(e.key === "Escape") setNavQuery(""); if(e.key === "Enter" && visibleNavigation.length === 1) {setJobTarget(null); setActivePage(visibleNavigation[0].id); setShowForm(false); setError(""); setSuccess(""); setNavQuery("");} }} />
          {navQuery ? <button type="button" aria-label="Clear search" onClick={() => setNavQuery("")}>×</button> : <kbd>Ctrl K</kbd>}
        </div>
        <nav className="wg-navigation" aria-label="Main navigation">
          {visibleNavigation.length === 0 && <div className="wg-nav-empty">No matching workspaces</div>}
          {visibleNavigation.map((item, index) => {
            const isProduction = item.group === "PRODUCTION MANAGEMENT";
            const firstInGroup = item.group !== visibleNavigation[index - 1]?.group;
            return (
              <div key={item.id} className="wg-inline-nav-entry">
                {firstInGroup && (isProduction ? (
                  <button type="button" className="wg-production-section-toggle"
                    aria-expanded={productionExpanded || !!navQuery.trim()}
                    aria-label="Toggle Production Management departments"
                    onClick={() => setProductionExpanded(value => !value)}>
                    <span>{isAdmin ? "Production Management" : "My Production"}</span>
                    <span aria-hidden="true">{productionExpanded ? "⌄" : "›"}</span>
                  </button>
                ) : <button type="button" className="wg-command-group" aria-expanded={!closedGroups.includes(item.group) || !!navQuery.trim()} onClick={() => setClosedGroups(groups => groups.includes(item.group) ? groups.filter(g => g !== item.group) : [...groups, item.group])}><span>
  {item.id === "pre-order"
    ? "PRE-ORDER MANAGEMENT"
    : item.group}
</span><span aria-hidden="true">{closedGroups.includes(item.group) ? "›" : "⌄"}</span></button>)}
                {(navQuery.trim() || (isProduction ? productionExpanded : !closedGroups.includes(item.group))) && (
                  <button type="button"
                    className={`wg-nav-item ${isProduction ? "wg-department-nav-item" : ""} ${(activePage === item.id || (item.id === "attendance" && activePage === "leave")) ? "active" : ""}`}
                    aria-current={(activePage === item.id || (item.id === "attendance" && activePage === "leave")) ? "page" : undefined}
                    aria-label={item.label} title={item.label}
                    onClick={() => { setJobTarget(null); if(item.id === "production-orders" && window.location.pathname !== "/production/orders") { window.history.pushState({}, "", "/production/orders"); window.dispatchEvent(new PopStateEvent("popstate")); } setActivePage(item.id); setNavQuery(""); if(isProduction) setProductionExpanded(true); else setClosedGroups(groups => groups.filter(g => g !== item.group)); setShowForm(false); setError(""); setSuccess(""); }}>
                    <span className="wg-nav-icon" aria-hidden="true"><SidebarIcon id={item.id} /></span>
                    <span className="wg-nav-label">{item.label}</span>
                    {(activePage === item.id || (item.id === "attendance" && activePage === "leave")) && <span className="wg-nav-active-dot" />}
                  </button>
                )}
              </div>
            );
          })}
        </nav>


          
<div
  className="wg-sidebar-footer wg-account-footer"
  ref={accountRef}
>
  <button
    ref={accountButton}
    type="button"
    className="wg-user-mini wg-account-trigger"
    aria-label="Account options"
    aria-expanded={accountOpen}
    aria-controls={accountOpen ? "wg-account-panel" : undefined}
    onClick={() => setAccountOpen(value => !value)}
  >
    <span className="wg-avatar">
      {(user.username || "U").slice(0, 1).toUpperCase()}
    </span>

    <span className="wg-user-mini-copy">
      <strong>{user.username}</strong>
      <small>
        {isAdmin ? "Administrator" : "Employee"}
      </small>
    </span>

    <span
      className="wg-user-menu-dots"
      aria-hidden="true"
    >
      ···
    </span>
  </button>

  {accountOpen && (
    <div
      id="wg-account-panel"
      className="wg-account-panel"
      role="group"
      aria-label="Account options"
    >
      <div className="wg-account-heading">
        <span className="wg-account-avatar">
          {(user.username || "U").slice(0, 1).toUpperCase()}
        </span>

        <div>
          <strong>{user.username}</strong>
          <small>
            {isAdmin ? "Administrator" : "Employee"}
          </small>
        </div>
      </div>

      <div className="wg-account-links">
        {[
          {
            id: "profile",
            label: "My Profile"
          },
          ...(!isAdmin
            ? [
                {
                  id: "employment",
                  label: "Employment"
                }
              ]
            : []),
          {
            id: "settings",
            label: "Settings"
          }
        ].map(item => (
          <button
            key={item.id}
            type="button"
            className={
              (activePage === item.id || (item.id === "attendance" && activePage === "leave")) ? "selected" : ""
            }
            aria-current={
              (activePage === item.id || (item.id === "attendance" && activePage === "leave")) ? "page" : undefined
            }
            onClick={() => {
              setAccountOpen(false);
              setJobTarget(null);
              setActivePage(item.id);
              setNavQuery("");
              setShowForm(false);
              setError("");
              setSuccess("");
            }}
          >
            <SidebarIcon id={item.id} />

            <span>{item.label}</span>

            <span
              className="wg-account-arrow"
              aria-hidden="true"
            >
              ›
            </span>
          </button>
        ))}
      </div>

      <div className="wg-account-exit">
        <button
          type="button"
          onClick={() => {
            setAccountOpen(false);
            handleLogout();
          }}
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 17l5-5-5-5M15 12H3M14 3h7v18h-7" />
          </svg>

          <span>Sign out</span>
        </button>
      </div>
    </div>
  )}
</div>


      </aside>

      <main className="wg-main">
        <div className="wg-topbar wg-topbar-crystal">
          <div className="wg-topbar-left">
            <NotificationCenter key={token} accountId={user.id} role={user.role} onOpenWorkspace={(page, notice) => { setJobTarget(null); setActivePage(page); setNavQuery(""); setShowForm(false); setError(""); setSuccess(""); if (page === "attendance") setRegularizationTarget(previous => ({ version: (previous?.version ?? 0) + 1, message: notice.message })); }} onOpenPreOrder={target => {setPreOrderTarget(target); setPreOrderVersion(v=>v+1); setActivePage("pre-order"); setNavQuery(""); setClosedGroups(groups=>groups.filter(g=>g!=="")); setShowForm(false); setError(""); setSuccess("");}} onOpenProduction={(notice) => { setJobTarget(previous => ({orderId: notice.order_id, taskId: notice.task_id, taken: notice.notification_type === "job_taken", version: (previous?.version ?? 0) + 1})); setActivePage(isAdmin ? "production" : "my-production"); setProductionExpanded(true); setNavQuery(""); setShowForm(false); setError(""); setSuccess(""); }} />
          </div>
        </div>

        <div className="wg-page-content">
          {!["attendance", "leave", "production", "fiveS", "holidays", "daily-report", "pre-order"].includes(activePage) && !selectedProduction && (isAdmin || activePage !== "dashboard") && (
  <div className="wg-page-heading">
            <div><div className="wg-eyebrow">{isAdmin ? "ADMIN CONSOLE" : "EMPLOYEE PORTAL"}</div><h1>{activeMeta.title}</h1><p>{activeMeta.description}</p></div>
            {activePage === "employees" && isAdmin && <button className="add-employee-button wg-primary-action" onClick={toggleForm} type="button">{showForm ? "Cancel" : "+ Add Employee"}</button>}
           </div>
)}

          {error && activePage !== "employees" && <p className="error-message wg-global-message">{error}</p>}
          {success && activePage !== "employees" && <p className="success-message wg-global-message">{success}</p>}

          {activePage === "dashboard" && !isAdmin && <EmployeeDashboard user={user} onNavigate={page => {setJobTarget(null);setActivePage(page === "daily-report" ? "fiveS" : page);}} onJob={id => {setJobTarget(previous => ({orderId:null,taskId:id,taken:false,version:(previous?.version ?? 0)+1}));setActivePage("my-production");}} />}
          {activePage === "dashboard" && isAdmin && (
            <>
              <section className="ref-hero"><svg className="ref-wave" viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true"><path d="M0 165 C130 185 220 190 310 92 S420 30 490 105 S590 170 670 75 S770 115 810 92 S860 0 1000 40" fill="none" stroke="#70faff" strokeWidth="2"/><path d="M0 175 C180 210 240 160 330 110 S430 65 510 130 S650 130 720 65 S840 160 1000 65 V180 H0Z" fill="#82bfff" opacity=".17"/></svg><div><small>YOUR WORKSPACE</small><h2>Good to see you, {user.username}.</h2><p>Here’s what’s happening across your workforce today.</p></div><div className="ref-orbit"><strong>360</strong></div></section>
              <div className="ref-kpis">{[{name:"Total employees",n:employees.length,desc:"People in your organisation",Icon:Users,tone:"blue"},{name:"Present",n:attendanceCount("present"),desc:"Present today",Icon:UserCheck,tone:"green"},{name:"Absent",n:attendanceCount("absent"),desc:"Recorded absent today",Icon:UserX,tone:"violet"},{name:"Half Day",n:attendanceCount("half_day"),desc:"Half-day attendance today",Icon:Clock,tone:"amber"}].map(({name,n,desc,Icon,tone})=><article key={name} className={`ref-tile ref-${tone}`} style={name === "Absent" ? ({"--accent":"#dc2626","--tint":"#ffd6df"} as CSSProperties) : undefined}><span className="ref-icon"><Icon size={30}/></span><div><h3>{name}</h3><strong>{n ?? "—"}</strong><p>{desc}</p></div><span className="ref-percent">{n === null ? "—" : employees.length ? Math.round(n/employees.length*100)+"%" : "0%"}</span></article>)}</div>
              <div className="ref-section-heading"><Users/><div><h2>People overview</h2><p>Employee status across your organisation</p></div><button type="button" onClick={()=>setActivePage("employees")}>View directory →</button></div>
              <div className="ref-people"><section className="ref-distribution"><div className="ref-section-heading"><BarChart3/><div><h2>Workforce distribution</h2><p>Employee status breakdown</p></div></div><div className="ref-bar" role="img" aria-label="Workforce status distribution">{[activeEmployees,onLeaveEmployees,inactiveEmployees].map((n,i)=><span key={i} style={{flex:n,background:["#08bd65","#ffb520","#91a4c1"][i]}}/>)}</div><div className="ref-legend">{["Active","On leave","Inactive"].map((name,i)=><div key={name}><i style={{background:["#08bd65","#ffb520","#91a4c1"][i]}}/>{name}<b>{employees.length?Math.round([activeEmployees,onLeaveEmployees,inactiveEmployees][i]/employees.length*100):0}%</b></div>)}</div></section><section className="ref-donut-card"><div className="ref-donut" style={{background:employees.length?`conic-gradient(#08bd65 0 ${activeEmployees/employees.length*100}%,#ffb520 0 ${(activeEmployees+onLeaveEmployees)/employees.length*100}%,#91a4c1 0)` : "#e1e9f5"}}><div><strong>{employees.length}</strong><small>Employees</small></div></div><div className="ref-donut-list">{["Active","On leave","Inactive"].map((name,i)=><div key={name}><i style={{background:["#08bd65","#ffb520","#91a4c1"][i]}}/>{name}<b>{[activeEmployees,onLeaveEmployees,inactiveEmployees][i]}</b><b>{employees.length?Math.round([activeEmployees,onLeaveEmployees,inactiveEmployees][i]/employees.length*100):0}%</b></div>)}</div></section></div>
              <div className="ref-section-heading"><Zap/><div><h2>Quick access</h2><p>Jump straight into the tools you use most</p></div></div><div className="ref-quick">{[{name:"Attendance",desc:"Calendar and work hours",page:"attendance",Icon:CalendarCheck,tone:"blue"},{name:"Leave requests",desc:"Applications and approvals",page:"leave",Icon:FileText,tone:"violet"},{name:"Holidays",desc:"Company calendar",page:"holidays",Icon:CalendarDays,tone:"amber"}].map(({name,desc,page,Icon,tone})=><button type="button" key={page} className={`ref-tile ref-${tone}`} onClick={()=>setActivePage(page)}><span className="ref-icon"><Icon size={30}/></span><div><h3>{name}</h3><p>{desc}</p></div><ChevronRight size={20}/></button>)}</div>
              {!apiConnected&&<p role="alert">Backend connection needs attention.</p>}
            </>
          )}

          {activePage === "employees" && isAdmin && <section className="wg-module-page">
            <div className="wg-module-toolbar"><div className="employee-search"><span className="search-icon" aria-hidden="true">⌕</span><input type="search" placeholder="Search name, employee code, email or department..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search employees" />{searchTerm && <button type="button" className="clear-search-button" onClick={() => setSearchTerm("")}>Clear</button>}</div><div className="department-filter"><span className="department-filter-label">Department</span><SearchableSelect ariaLabel="Filter employees by department" value={selectedDepartment} onChange={setSelectedDepartment} options={departments.map((department) => ({ value: department, label: department === "All" ? "All Departments" : department }))} /></div></div>
            <p className="search-result-count">Showing {filteredEmployees.length} of {employees.length} employees</p>
            {success && <p className="success-message">{success}</p>}{error && <p className="error-message">{error}</p>}
            {showForm && <EmployeeForm form={form} saving={saving} isEditing={editingId !== null} onChange={handleChange} onSubmit={handleSubmit} onCancel={handleCancel} />}
            {loading ? <p className="info-message">Loading employees...</p> : filteredEmployees.length > 0 ? <EmployeeTable employees={filteredEmployees} onEdit={handleEdit} onDelete={handleDelete} onStatusChange={handleStatusChange} /> : <div className="no-employees-found"><h3>No employees found</h3><p>{searchTerm || selectedDepartment !== "All" ? "Try changing your search or selecting All Departments." : "Add your first employee to see the employee list here."}</p>{(searchTerm || selectedDepartment !== "All") && <button type="button" className="clear-search-button" onClick={() => { setSearchTerm(""); setSelectedDepartment("All"); }}>Clear Filters</button>}</div>}
          </section>}

          {activePage === "daily-report" && <section className="wg-module-page">{isAdmin ? <DailyReportWorkspace key={user.username} admin={isAdmin} /> : <button type="button" onClick={()=>setActivePage("fiveS")}>Open My Jobs</button>}</section>}
          {["attendance", "leave"].includes(activePage) && <section className="wg-module-page">
            {activePage === "attendance" ? <AttendanceCalendar employees={employees} user={user} regularizationTarget={regularizationTarget} onRegularizationTargetHandled={() => setRegularizationTarget(null)} /> : <LeaveManagement employees={employees} user={user} />}
          </section>}
 {activePage === "pre-order" && (
   <section className="wg-module-page">
     <PreOrderManagement key={`${user.username}:${preOrderVersion}`} user={user} notificationTarget={preOrderTarget} onNotificationConsumed={()=>setPreOrderTarget(null)} />
   </section>
 )}
 {isAdmin && activePage === "production" && (
  <section className="wg-module-page">
    <ProductionIntelligence key={`production-overview-${jobTarget?.version ?? 0}`} user={user} navigationTarget={jobTarget} />
  </section>
)}  
{activePage.startsWith("production-") && selectedProduction && (isAdmin || (user.role === "employee" && selectedProduction[0] === "orders")) && (
  <section className="wg-module-page">
    <ProductionIntelligence key={selectedProduction[0]} user={user} department={selectedProduction[0]==="orders"?undefined:selectedProduction[1]} ordersOnly={selectedProduction[0]==="orders"} />
  </section>
)}
{!isAdmin && activePage === "my-production" && <section className="wg-module-page"><EmployeeProductionStudio key={`${user.username}-${jobTarget?.version ?? 0}`} navigationTarget={jobTarget} /></section>}
{activePage === "fiveS" && (
  <section className="wg-module-page">
    <FiveSManagement
      user={user}
      employees={employees}
    />
  </section>
)}

                    {activePage === "holidays" && <section className="wg-module-page"><CompanyHolidayManager key="announcements" user={user} /></section>}
          {activePage === "accounts" && isAdmin && <section className="wg-module-page"><UserAccountManager employees={employees} /></section>}
          {activePage === "profile" && <section className="wg-module-page"><AccountProfile user={user} employees={employees} onLogout={handleLogout} /></section>}
          {!isAdmin && activePage === "employment" && <section className="wg-module-page"><Employment user={user} employees={employees} /></section>}
          {activePage === "settings" && <section className="wg-module-page"><Settings onLogout={handleLogout} /></section>}
        </div>
      </main>
    </div>
  );
}

export default App;




