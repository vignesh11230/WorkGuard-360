
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import EmployeeSummary from "./components/EmployeeSummary";
import EmployeeForm from "./components/EmployeeForm";
import EmployeeTable from "./components/EmployeeTable";
import AttendanceCalendar from "./components/AttendanceCalendar";
import LeaveManagement from "./components/LeaveManagement";
import CompanyHolidayManager from "./components/CompanyHolidayManager";
import UserAccountManager from "./components/UserAccountManager";
import AccountProfile from "./components/AccountProfile";
import Employment from "./components/Employment";
import Settings from "./components/Settings";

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

const API_URL = "http://localhost:4000/api/employees";

function App() {
  const [token, setToken] = useState<string | null>(() => getToken());

  const [user, setUser] = useState<LoggedInUser | null>(
    () => getSavedUser<LoggedInUser>()
  );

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
  const [activePage, setActivePage] = useState("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const isAdmin = user?.role === "admin";

  const handleLogin = (newToken: string, loggedInUser: LoggedInUser) => {
    saveAuth(newToken, loggedInUser);
    setToken(newToken);
    setUser(loggedInUser);
    setLoading(true);
    setError("");
  };

  const handleLogout = () => {
    clearAuth();
    setToken(null);
    setUser(null);
    setEmployees([]);
    setLoading(false);
    setShowForm(false);
    setEditingId(null);
    setError("");
    setSuccess("");
    setActivePage("dashboard");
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

  async function handleDelete(id: string) {
    if (!isAdmin) return;

    setError("");
    setSuccess("");

    try {
      const response = await fetch(`${API_URL}/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      const data: { message?: string } = await response.json();

      if (response.status === 401) {
        handleLogout();
        return;
      }

      if (!response.ok) {
        throw new Error(data.message || "Failed to delete employee.");
      }

      if (editingId === id) {
        handleCancel();
      }

      setSuccess("Employee deleted successfully!");
      await fetchEmployees();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not delete employee."
      );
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

  if (!token || !user) {
    return <Login onLogin={handleLogin} />;
  }

  const navigation = [
    ...(isAdmin ? [{ id: "employees", label: "Employees", icon: "♙", group: "WORKSPACE" }] : []),
    { id: "attendance", label: "Attendance", icon: "◷", group: "WORKSPACE" },
    { id: "leave", label: "PTO", icon: "▤", group: "WORKSPACE" },
    { id: "holidays", label: "Announcements", icon: "▣", group: "WORKSPACE" },
    ...(isAdmin ? [{ id: "accounts", label: "User Accounts", icon: "♧", group: "ADMINISTRATION" }] : []),
    { id: "profile", label: "My Profile", icon: "◎", group: "PERSONAL" },
    { id: "employment", label: "Employment", icon: "▣", group: "PERSONAL" },
    { id: "settings", label: "Settings", icon: "⚙", group: "PERSONAL" },
  ];

  const pageTitles: Record<string, { title: string; description: string }> = {
    dashboard: { title: "Overview", description: "Your workforce at a glance." },
    employees: { title: "Employee Directory", description: "Manage your people, teams and employment details." },
    attendance: { title: "Attendance", description: "Daily attendance, work hours and attendance reports." },
    leave: {
  title: "PTO (Paid Time Off)",
  description: "Apply for leave and manage paid time off.",
},
    holidays: { title: "Announcements", description: "Company announcements and important dates." },
    accounts: { title: "User Accounts", description: "Manage employee access to WorkGuard 360." },
    profile: { title: "My Profile", description: "Your personal and contact information." },
    employment: { title: "Employment", description: "Your employment information and work details." },
    settings: { title: "Settings", description: "Manage your account settings and password." },
  };

  const activeMeta = pageTitles[activePage] ?? pageTitles.dashboard;
  const activeEmployees = employees.filter((employee) => employee.employment_status === "active").length;
  const onLeaveEmployees = employees.filter((employee) => employee.employment_status === "on_leave").length;
  const inactiveEmployees = employees.filter((employee) => employee.employment_status === "inactive").length;

  return (
    <div className={`wg-layout ${sidebarCollapsed ? "wg-sidebar-collapsed" : ""}`}>
      <aside className="wg-sidebar">
        <div className="wg-brand">
          <div className="wg-brand-mark">W</div>
          <div className="wg-brand-copy">
            <strong>WorkGuard <span>360</span></strong>
            <small>WORKFORCE MANAGEMENT</small>
          </div>
          <button className="wg-collapse-button" type="button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label="Toggle sidebar">
            {sidebarCollapsed ? "›" : "‹"}
          </button>
        </div>

       
        <nav className="wg-navigation" aria-label="Main navigation">
          {navigation.map((item, index) => (
            <div key={item.id}>
              {item.group !== (navigation[index - 1]?.group) && item.id !== "dashboard" && (
                <div className="wg-nav-group-label">{item.group}</div>
              )}
              <button
                type="button"
                className={`wg-nav-item ${activePage === item.id ? "active" : ""}`}
                onClick={() => { setActivePage(item.id); setShowForm(false); setError(""); setSuccess(""); }}
                title={sidebarCollapsed ? item.label : undefined}
              >
                <span className="wg-nav-icon">{item.icon}</span>
                <span className="wg-nav-label">{item.label}</span>
                {activePage === item.id && <span className="wg-nav-active-dot" />}
              </button>
            </div>
          ))}
        </nav>

        <div className="wg-sidebar-footer">
          <div className="wg-connection-indicator"><span className={apiConnected ? "online" : "offline"} />{!sidebarCollapsed && (apiConnected ? "System connected" : "Connection unavailable")}</div>
          <button type="button" className="wg-user-mini" onClick={() => setActivePage("profile")}>
            <span className="wg-avatar">{(user.username || "U").slice(0, 1).toUpperCase()}</span>
            <span className="wg-user-mini-copy"><strong>{user.username}</strong><small>{isAdmin ? "Administrator" : "Employee"}</small></span>
            <span className="wg-user-menu-dots">···</span>
          </button>
          <button type="button" className="wg-logout-button" onClick={handleLogout}>↪ <span>Sign out</span></button>
        </div>
      </aside>

      <main className="wg-main">
        <div className="wg-topbar">
          <div className="wg-breadcrumb"><span>WorkGuard 360</span><b>/</b><strong>{activeMeta.title}</strong></div>
          <div className="wg-topbar-right"><span className="wg-date-label">People · Attendance · Operations</span><span className="wg-topbar-avatar">{(user.username || "U").slice(0, 1).toUpperCase()}</span></div>
        </div>

        <div className="wg-page-content">
          <div className="wg-page-heading">
            <div><div className="wg-eyebrow">{isAdmin ? "ADMIN CONSOLE" : "EMPLOYEE PORTAL"}</div><h1>{activeMeta.title}</h1><p>{activeMeta.description}</p></div>
            {activePage === "employees" && isAdmin && <button className="add-employee-button wg-primary-action" onClick={toggleForm} type="button">{showForm ? "Cancel" : "+ Add Employee"}</button>}
          </div>

          {error && activePage !== "employees" && <p className="error-message wg-global-message">{error}</p>}
          {success && activePage !== "employees" && <p className="success-message wg-global-message">{success}</p>}

          {activePage === "dashboard" && (
            <>
              <section className="wg-welcome-panel">
                <div><span className="wg-welcome-kicker">YOUR WORKSPACE</span><h2>Good to see you, {user.username}.</h2><p>Here’s what’s happening across your workforce today.</p></div>
                <div className="wg-welcome-art" aria-hidden="true"><span>360</span><i /><i /><i /></div>
              </section>
              {isAdmin && <div className="wg-kpi-grid">
                <article className="wg-kpi-card"><div className="wg-kpi-top"><span>Total employees</span><span className="wg-kpi-icon blue">♙</span></div><strong>{employees.length}</strong><small>People in your organisation</small></article>
                <article className="wg-kpi-card"><div className="wg-kpi-top"><span>Active employees</span><span className="wg-kpi-icon green">✓</span></div><strong>{activeEmployees}</strong><small>Currently active</small></article>
                <article className="wg-kpi-card"><div className="wg-kpi-top"><span>On leave</span><span className="wg-kpi-icon amber">◷</span></div><strong>{onLeaveEmployees}</strong><small>Marked as on leave</small></article>
                <article className="wg-kpi-card"><div className="wg-kpi-top"><span>Inactive</span><span className="wg-kpi-icon slate">—</span></div><strong>{inactiveEmployees}</strong><small>Inactive employee records</small></article>
              </div>}
              {isAdmin && <section className="wg-dashboard-section"><div className="wg-section-title"><div><h2>People overview</h2><p>Employee status across your organisation</p></div><button type="button" className="wg-text-action" onClick={() => setActivePage("employees")}>View directory →</button></div><EmployeeSummary employees={employees} /></section>}
              <section className="wg-dashboard-section"><div className="wg-section-title"><div><h2>Quick access</h2><p>Jump straight into the tools you use most</p></div></div><div className="wg-quick-grid">
                <button type="button" onClick={() => setActivePage("attendance")}><span className="wg-quick-icon blue">◷</span><strong>Attendance</strong><small>Calendar and work hours</small><b>→</b></button>
                <button type="button" onClick={() => setActivePage("leave")}><span className="wg-quick-icon violet">▤</span><strong>Leave requests</strong><small>Applications and approvals</small><b>→</b></button>
                <button type="button" onClick={() => setActivePage("holidays")}><span className="wg-quick-icon amber">▣</span><strong>Holidays</strong><small>Company calendar</small><b>→</b></button>
              </div></section>
              <section className="wg-dashboard-section wg-status-strip"><span className={apiConnected ? "online" : "offline"} /><div><strong>{apiConnected ? "Backend connected" : "Backend connection needs attention"}</strong><small>{apiConnected ? "Your employee data is up to date." : "Check that the backend server is running."}</small></div></section>
            </>
          )}

          {activePage === "employees" && isAdmin && <section className="wg-module-page">
            <div className="wg-module-toolbar"><div className="employee-search"><span className="search-icon" aria-hidden="true">⌕</span><input type="search" placeholder="Search name, employee code, email or department..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search employees" />{searchTerm && <button type="button" className="clear-search-button" onClick={() => setSearchTerm("")}>Clear</button>}</div><div className="department-filter"><label htmlFor="department-filter">Department</label><select id="department-filter" value={selectedDepartment} onChange={(event) => setSelectedDepartment(event.target.value)}>{departments.map((department) => <option key={department} value={department}>{department === "All" ? "All Departments" : department}</option>)}</select></div></div>
            <p className="search-result-count">Showing {filteredEmployees.length} of {employees.length} employees</p>
            {success && <p className="success-message">{success}</p>}{error && <p className="error-message">{error}</p>}
            {showForm && <EmployeeForm form={form} saving={saving} isEditing={editingId !== null} onChange={handleChange} onSubmit={handleSubmit} onCancel={handleCancel} />}
            {loading ? <p className="info-message">Loading employees...</p> : filteredEmployees.length > 0 ? <EmployeeTable employees={filteredEmployees} onEdit={handleEdit} onDelete={handleDelete} onStatusChange={handleStatusChange} /> : <div className="no-employees-found"><h3>No employees found</h3><p>{searchTerm || selectedDepartment !== "All" ? "Try changing your search or selecting All Departments." : "Add your first employee to see the employee list here."}</p>{(searchTerm || selectedDepartment !== "All") && <button type="button" className="clear-search-button" onClick={() => { setSearchTerm(""); setSelectedDepartment("All"); }}>Clear Filters</button>}</div>}
          </section>}

          {activePage === "attendance" && <section className="wg-module-page"><AttendanceCalendar employees={employees} user={user} /></section>}
          {activePage === "leave" && <section className="wg-module-page"><LeaveManagement employees={employees} user={user} /></section>}
                    {activePage === "holidays" && <section className="wg-module-page"><CompanyHolidayManager user={user} /></section>}
          {activePage === "accounts" && isAdmin && <section className="wg-module-page"><UserAccountManager employees={employees} /></section>}
          {activePage === "profile" && <section className="wg-module-page"><AccountProfile user={user} employees={employees} onLogout={handleLogout} /></section>}
          {activePage === "employment" && <section className="wg-module-page"><Employment user={user} employees={employees} /></section>}
          {activePage === "settings" && <section className="wg-module-page"><Settings onLogout={handleLogout} /></section>}
        </div>
      </main>
    </div>
  );
}

export default App;
