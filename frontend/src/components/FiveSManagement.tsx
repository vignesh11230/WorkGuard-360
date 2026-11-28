
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Employee } from "../types/employee";
import type { LoggedInUser } from "./Login";
import { getToken } from "../utils/auth";
import "./FiveSManagement.css";

const API = "http://localhost:4000/api/5s";

type Status =
  | "assigned"
  | "in_progress"
  | "pending_review"
  | "approved"
  | "rejected";

interface DailySubmission {
  id: string;
  work_date: string;
  status:
    | "pending"
    | "submitted"
    | "approved"
    | "rejected"
    | "missed";
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_comment: string | null;
}

interface Job {
  id: string;
  title: string;
  category: string;
  description: string;
  assigned_employee_id: string | null;
  assigned_employee_name: string;
  assigned_employee_code: string | null;
  status: Status;
  due_at: string | null;
  created_at: string;
  started_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_comment: string | null;
  evidence_count: number;
  latest_evidence_id: string | null;
  schedule_type: "single" | "continuous";
  start_date: string | null;
  end_date: string | null;
  daily_submissions: DailySubmission[];
}

interface Evidence {
  id: string;
  created_at: string;
  mime_type: string;
  file_size: number;
  daily_submission_id: string | null;
  work_date?: string | null;
}

interface Audit {
  id: string;
  actor_username: string;
  action: string;
  details: string | null;
  created_at: string;
}

interface Props {
  user: LoggedInUser;
  employees: Employee[];
}

const dailyStatusLabels: Record<
  DailySubmission["status"],
  string
> = {
  pending: "Pending",
  submitted: "Awaiting review",
  approved: "Approved",
  rejected: "Needs correction",
  missed: "Missed",
};

const statusLabels: Record<Status, string> = {
  assigned: "Assigned",
  in_progress: "In progress",
  pending_review: "Pending review",
  approved: "Approved",
  rejected: "Needs revision",
};

function formatWorkDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

function indiaToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function formatDate(value?: string | null) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not set"
    : date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();

  if (!token) {
    throw new Error("Your session has expired. Please log in again.");
  }

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);

  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Something went wrong.");
  }

  return data as T;
}

function CameraCapture({
  onCapture,
  onClose,
}: {
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Camera access requires localhost or a secure HTTPS connection."
          );
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
          },
        });

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (active) setReady(true);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to access the camera."
          );
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  function capture() {
    const video = videoRef.current;

    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("Camera is not ready. Please try again.");
      return;
    }

    const canvas = document.createElement("canvas");

    const maxWidth = 1600;
    const scale = Math.min(1, maxWidth / video.videoWidth);

    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const context = canvas.getContext("2d");

    if (!context) {
      setError("Unable to capture the image.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError("Unable to create photo.");
          return;
        }

        const file = new File(
          [blob],
          `five-s-${Date.now()}.jpg`,
          { type: "image/jpeg" }
        );

        onCapture(file);
      },
      "image/jpeg",
      0.85
    );
  }

  return (
    <div className="wgs-overlay" role="dialog" aria-modal="true">
      <div className="wgs-camera-dialog">
        <div className="wgs-dialog-heading">
          <div>
            <span className="wgs-eyebrow">PHOTO EVIDENCE</span>
            <h3>Capture completed work</h3>
          </div>
          <button
            type="button"
            className="wgs-icon-button"
            onClick={onClose}
            aria-label="Close camera"
          >
            ✕
          </button>
        </div>

        <div className="wgs-camera-frame">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
          />
          {!ready && !error && (
            <div className="wgs-camera-loading">
              Connecting to camera...
            </div>
          )}
        </div>

        {error && <p className="wgs-error">{error}</p>}

        <p className="wgs-muted">
          Capture the work clearly. The server records the
          submission time when you upload the photo.
        </p>

        <div className="wgs-actions">
          <button
            type="button"
            className="wgs-button wgs-button-secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wgs-button wgs-button-primary"
            disabled={!ready}
            onClick={capture}
          >
            ◎ Capture photo
          </button>
        </div>
      </div>
    </div>
  );
}

export default function FiveSManagement({
  user,
  employees,
}: Props) {
  const isAdmin = user.role === "admin";

  const [jobs, setJobs] = useState<Job[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState("");

const [scheduleType, setScheduleType] = useState<
  "single" | "continuous"
>("single");

const [startDate, setStartDate] = useState("");
const [endDate, setEndDate] = useState("");

  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [dueAt, setDueAt] = useState("");

  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const photoUrlsRef = useRef<Record<string, string>>({});

  const [cameraJob, setCameraJob] = useState<Job | null>(null);
  const [cameraDay, setCameraDay] = useState<DailySubmission | null>(null);
  const [dailyReviewComments, setDailyReviewComments] = useState<Record<string, string>>({});
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [reviewComment, setReviewComment] = useState("");

  const clearNotice = () => {
    setError("");
    setSuccess("");
  };

  const loadJobs = useCallback(async () => {
    try {
      const [jobsResponse, categoriesResponse] = await Promise.all([
        apiRequest<{ success: boolean; jobs: Job[] }>("/jobs"),
        apiRequest<{ success: boolean; categories: string[] }>(
          "/categories"
        ),
      ]);

      setJobs(jobsResponse.jobs);
      setCategories(categoriesResponse.categories);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load jobs."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    return () => {
      Object.values(photoUrlsRef.current).forEach((url) =>
        URL.revokeObjectURL(url)
      );
    };
  }, []);

  useEffect(() => {
    if (!photoFile) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(photoFile);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  async function loadHistory(job: Job) {
    setSelectedJob(job);
    setHistoryLoading(true);
    setEvidence([]);
    setAudit([]);
    setReviewComment(job.reviewer_comment || "");

    try {
      const response = await apiRequest<{
        evidence: Evidence[];
        audit: Audit[];
      }>(`/jobs/${job.id}/history`);

      setEvidence(response.evidence);
      setAudit(response.audit);
      const token = getToken();
      if (!token) return;

      const loaded: Record<string, string> = {};
      await Promise.all(response.evidence.map(async (item) => {
        try {
          const result = await fetch(`${API}/evidence/${item.id}/photo`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (result.ok) {
            const blob = await result.blob();
            loaded[item.id] = URL.createObjectURL(blob);
          }
        } catch {
          // A missing photo must not prevent the remaining evidence from loading.
        }
      }));

      Object.values(photoUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
      photoUrlsRef.current = loaded;
      setPhotoUrls(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load job history.");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function createJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearNotice();

    if (!employeeId) {
      setError("Please select an employee.");
      return;
    }

    setBusy(true);

    try {
      await apiRequest("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title,
          category,
          description,
          employee_id: employeeId,
          due_at: dueAt ? new Date(dueAt).toISOString() : null,

schedule_type: scheduleType,
start_date: scheduleType === "continuous" ? startDate : null,
end_date: scheduleType === "continuous" ? endDate : null,

        }),
      });

      setShowCreate(false);
      setTitle("");
      setCategory("");
      setDescription("");
      setEmployeeId("");
      setDueAt("");
      setScheduleType("single");
      setStartDate("");
      setEndDate("");
      setSuccess("Job created and assigned successfully.");
      await loadJobs();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create job."
      );
    } finally {
      setBusy(false);
    }
  }

  async function startJob(job: Job) {
    clearNotice();
    setBusy(true);

    try {
      await apiRequest(`/jobs/${job.id}/start`, {
        method: "PATCH",
      });

      setSuccess("Job started successfully.");
      await loadJobs();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start job."
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitEvidence() {
    if (!cameraJob || !photoFile) return;

    clearNotice();
    setBusy(true);

    try {
      const form = new FormData();
      form.append("photo", photoFile);

      const endpoint = cameraDay
        ? `/jobs/${cameraJob.id}/daily/${cameraDay.id}/evidence`
        : `/jobs/${cameraJob.id}/evidence`;
      await apiRequest(endpoint, { method: "POST", body: form });

      setSuccess(cameraDay ? "Daily photo submitted for Admin review." : "Photo submitted for Admin review.");
      setCameraJob(null);
      setCameraDay(null);
      setPhotoFile(null);
      await loadJobs();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit evidence."
      );
    } finally {
      setBusy(false);
    }
  }

  async function reviewJob(
    job: Job,
    decision: "approved" | "rejected"
  ) {
    clearNotice();

    if (decision === "rejected" && !reviewComment.trim()) {
      setError("Please explain why the work was rejected.");
      return;
    }

    setBusy(true);

    try {
      await apiRequest(`/jobs/${job.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          comment: reviewComment,
        }),
      });

      setSelectedJob(null);
      setSuccess(
        decision === "approved"
          ? "Job approved successfully."
          : "Job returned to employee for correction."
      );

      await loadJobs();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Review failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function reviewDay(job: Job, day: DailySubmission, decision: "approved" | "rejected") {
    const comment = (dailyReviewComments[day.id] || "").trim();
    if (decision === "rejected" && !comment) {
      setError("Enter a reason before rejecting this day's work.");
      return;
    }
    clearNotice();
    setBusy(true);
    try {
      await apiRequest(`/jobs/${job.id}/daily/${day.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ decision, comment }),
      });
      setSuccess(`Work for ${formatWorkDate(day.work_date)} ${decision}.`);
      setDailyReviewComments((prev) => ({ ...prev, [day.id]: "" }));
      await loadJobs();
      const refreshed = await apiRequest<{ jobs: Job[] }>("/jobs");
      const updated = refreshed.jobs.find((item) => item.id === job.id);
      if (updated) setSelectedJob(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to review daily work.");
    } finally {
      setBusy(false);
    }
  }

  function openDailyCamera(job: Job, day: DailySubmission) {
    clearNotice();
    setCameraJob(job);
    setCameraDay(day);
    setPhotoFile(null);
  }

  const filteredJobs = jobs.filter((job) => {
    const matchesStatus =
      filter === "all" || job.status === filter;

    const text = [
      job.title,
      job.category,
      job.description,
      job.assigned_employee_name,
      job.assigned_employee_code || "",
    ]
      .join(" ")
      .toLowerCase();

    return (
      matchesStatus &&
      text.includes(search.trim().toLowerCase())
    );
  });

  const stats = {
    total: jobs.length,
    active: jobs.filter((job) =>
      ["assigned", "in_progress"].includes(job.status)
    ).length,
    pending: jobs.filter(
      (job) => job.status === "pending_review"
    ).length,
    approved: jobs.filter(
      (job) => job.status === "approved"
    ).length,
  };

  const activeEmployees = employees.filter(
    (employee) => employee.employment_status === "active"
  );

  return (
    <div className="wgs-root">
      <div className="wgs-hero">
        <div>
          <div className="wgs-eyebrow">
            WORKGUARD 360 / OPERATIONS
          </div>
          <h2>
            {isAdmin ? "5S Command Center" : "My 5S Workspace"}
          </h2>
          <p>
            {isAdmin
              ? "Assign workplace responsibilities, track execution and verify every completed job."
              : "Your assigned responsibilities, progress and evidence in one workspace."}
          </p>
        </div>

        <div className="wgs-hero-actions">
          <button
            className="wgs-button wgs-button-secondary"
            type="button"
            onClick={() => void loadJobs()}
          >
            ↻ Refresh
          </button>

          {isAdmin && (
            <button
              className="wgs-button wgs-button-primary"
              type="button"
              onClick={() => {
                clearNotice();
                setShowCreate(true);
              }}
            >
              + Create job
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="wgs-alert wgs-alert-error">
          <span>{error}</span>
          <button onClick={() => setError("")}>✕</button>
        </div>
      )}

      {success && (
        <div className="wgs-alert wgs-alert-success">
          <span>{success}</span>
          <button onClick={() => setSuccess("")}>✕</button>
        </div>
      )}

      <div className="wgs-stats">
        <div className="wgs-stat">
          <div className="wgs-stat-icon">▦</div>
          <span>Total jobs</span>
          <strong>{stats.total}</strong>
          <small>All assignments</small>
        </div>

        <div className="wgs-stat">
          <div className="wgs-stat-icon">◷</div>
          <span>Active work</span>
          <strong>{stats.active}</strong>
          <small>Assigned or started</small>
        </div>

        <div className="wgs-stat">
          <div className="wgs-stat-icon">◎</div>
          <span>Pending review</span>
          <strong>{stats.pending}</strong>
          <small>Awaiting verification</small>
        </div>

        <div className="wgs-stat">
          <div className="wgs-stat-icon">✓</div>
          <span>Approved</span>
          <strong>{stats.approved}</strong>
          <small>Verified completion</small>
        </div>
      </div>

      <section className="wgs-panel">
        <div className="wgs-panel-heading">
          <div>
            <h3>
              {isAdmin ? "Job management" : "My assigned jobs"}
            </h3>
            <p>
              {filteredJobs.length} job
              {filteredJobs.length === 1 ? "" : "s"} found
            </p>
          </div>

          <div className="wgs-toolbar">
            <input
              className="wgs-input wgs-search"
              placeholder="Search jobs or employees..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />

            <select
              className="wgs-input"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">All statuses</option>
              {Object.entries(statusLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="wgs-empty">Loading jobs...</div>
        ) : filteredJobs.length === 0 ? (
          <div className="wgs-empty">
            <div className="wgs-empty-icon">▧</div>
            <h3>No jobs found</h3>
            <p>
              {isAdmin
                ? "Create your first workplace job to get started."
                : "Your assigned jobs will appear here."}
            </p>
          </div>
        ) : (
          <div className="wgs-job-list">
            {filteredJobs.map((job) => (
              <article className="wgs-job" key={job.id}>
                <div className="wgs-job-main">
                  <div className="wgs-job-topline">
                    <span className="wgs-category">
                      {job.category}
                    </span>
                    <span
                      className={`wgs-status wgs-status-${job.status}`}
                    >
                      <span className="wgs-status-dot" />
                      {statusLabels[job.status]}
                    </span>
                  </div>

                  <h4>{job.title}</h4>
                  <p className="wgs-job-description">
                    {job.description}
                  </p>

                  <div className="wgs-job-meta">
                    <span>
                      ◉ {job.assigned_employee_name}
                    </span>
                    <span>
                      {job.schedule_type === "continuous"
                        ? `▣ Continuous: ${job.start_date?.slice(0, 10) || "?"} to ${job.end_date?.slice(0, 10) || "?"}`
                        : `◷ Due: ${formatDate(job.due_at)}`}
                    </span>
                    <span>
                      ▣ Created: {formatDate(job.created_at)}
                    </span>
                    {job.evidence_count > 0 && (
                      <span>
                        ◎ {job.evidence_count} evidence
                      </span>
                    )}
                  </div>

                  {job.schedule_type === "continuous" && (
                    <div className="wgs-muted" style={{ marginTop: 10 }}>
                      <strong>Daily progress:</strong>{" "}
                      {(job.daily_submissions || []).filter((day) => day.status === "approved").length}
                      /{(job.daily_submissions || []).length} days approved
                      {" · "}
                      {(job.daily_submissions || []).filter((day) => day.status === "submitted").length} awaiting review
                    </div>
                  )}

                  {job.status === "rejected" &&
                    job.reviewer_comment && (
                      <div className="wgs-rejection">
                        <strong>Revision requested</strong>
                        <p>{job.reviewer_comment}</p>
                      </div>
                    )}
                </div>

                <div className="wgs-job-actions">
                  <button
                    type="button"
                    className="wgs-button wgs-button-secondary"
                    onClick={() => void loadHistory(job)}
                  >
                    View details
                  </button>

                  {!isAdmin && job.status === "assigned" && (
                    <button
                      type="button"
                      className="wgs-button wgs-button-primary"
                      disabled={busy}
                      onClick={() => void startJob(job)}
                    >
                      Start job
                    </button>
                  )}

                  {!isAdmin &&
                    job.schedule_type !== "continuous" &&
                    ["in_progress", "rejected"].includes(
                      job.status
                    ) && (
                      <button
                        type="button"
                        className="wgs-button wgs-button-primary"
                        disabled={busy}
                        onClick={() => {
                          clearNotice();
                          setCameraJob(job);
                          setCameraDay(null);
                          setPhotoFile(null);
                        }}
                      >
                        ◎ Add evidence
                      </button>
                    )}

                  {isAdmin &&
                    (job.schedule_type === "continuous"
                      ? (job.daily_submissions || []).some((day) => day.status === "submitted")
                      : job.status === "pending_review") && (
                      <button
                        type="button"
                        className="wgs-button wgs-button-primary"
                        onClick={() => void loadHistory(job)}
                      >
                        Review now
                      </button>
                    )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {showCreate && isAdmin && (
        <div
          className="wgs-overlay"
          role="dialog"
          aria-modal="true"
        >
          <div className="wgs-dialog">
            <div className="wgs-dialog-heading">
              <div>
                <span className="wgs-eyebrow">
                  NEW ASSIGNMENT
                </span>
                <h3>Create workplace job</h3>
              </div>
              <button
                type="button"
                className="wgs-icon-button"
                onClick={() => setShowCreate(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={(event) => void createJob(event)}>
              
<div className="wgs-field">
  <label htmlFor="wgs-schedule-type">
    Job schedule
  </label>

  <select
    id="wgs-schedule-type"
    className="wgs-input"
    value={scheduleType}
    onChange={(event) =>
      setScheduleType(
        event.target.value as "single" | "continuous"
      )
    }
  >
    <option value="single">Single Day Job</option>
    <option value="continuous">Continuous Job</option>
  </select>
</div>

{scheduleType === "continuous" && (
  <>
    <div className="wgs-field">
      <label htmlFor="wgs-start-date">
        Start date
      </label>

      <input
        id="wgs-start-date"
        className="wgs-input"
        type="date"
        value={startDate}
        required
        onChange={(event) =>
          setStartDate(event.target.value)
        }
      />
    </div>

    <div className="wgs-field">
      <label htmlFor="wgs-end-date">
        End date
      </label>

      <input
        id="wgs-end-date"
        className="wgs-input"
        type="date"
        value={endDate}
        min={startDate || undefined}
        required
        onChange={(event) =>
          setEndDate(event.target.value)
        }
      />
    </div>

    <p className="wgs-muted">
      Employees must submit a photo every working day.
      Sundays and company holidays are excluded.
    </p>
  </>
)}

              <div className="wgs-field">
                <label htmlFor="wgs-title">Job title</label>
                <input
                  id="wgs-title"
                  className="wgs-input"
                  value={title}
                  maxLength={180}
                  required
                  placeholder="Enter a clear job title"
                  onChange={(event) =>
                    setTitle(event.target.value)
                  }
                />
              </div>

              <div className="wgs-field">
                <label htmlFor="wgs-category">
                  Job category
                </label>
                <input
                  id="wgs-category"
                  className="wgs-input"
                  list="wgs-categories"
                  value={category}
                  maxLength={100}
                  required
                  placeholder="Choose or type a category"
                  onChange={(event) =>
                    setCategory(event.target.value)
                  }
                />
                <datalist id="wgs-categories">
                  {categories.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>

              <div className="wgs-field">
                <label htmlFor="wgs-description">
                  Job instructions
                </label>
                <textarea
                  id="wgs-description"
                  className="wgs-input wgs-textarea"
                  value={description}
                  required
                  maxLength={4000}
                  placeholder="Describe the work and expected outcome"
                  onChange={(event) =>
                    setDescription(event.target.value)
                  }
                />
              </div>

              <div className="wgs-field">
                <label htmlFor="wgs-employee">
                  Assign employee
                </label>
                <select
                  id="wgs-employee"
                  className="wgs-input"
                  value={employeeId}
                  required
                  onChange={(event) =>
                    setEmployeeId(event.target.value)
                  }
                >
                  <option value="">Select an employee</option>
                  {activeEmployees.map((employee) => (
                    <option
                      key={employee.id}
                      value={employee.id}
                    >
                      {employee.first_name}{" "}
                      {employee.last_name || ""} (
                      {employee.employee_code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="wgs-field">
                <label htmlFor="wgs-due">
                  Due date (optional)
                </label>
                <input
                  id="wgs-due"
                  type="datetime-local"
                  className="wgs-input"
                  value={dueAt}
                  onChange={(event) =>
                    setDueAt(event.target.value)
                  }
                />
              </div>

              <div className="wgs-actions">
                <button
                  type="button"
                  className="wgs-button wgs-button-secondary"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="wgs-button wgs-button-primary"
                  disabled={busy}
                >
                  {busy ? "Creating..." : "Create & assign"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cameraJob && !photoFile && (
        <CameraCapture
          onCapture={(file) => setPhotoFile(file)}
          onClose={() => {
            setCameraJob(null);
            setPhotoFile(null);
          }}
        />
      )}

      {cameraJob && photoFile && (
        <div
          className="wgs-overlay"
          role="dialog"
          aria-modal="true"
        >
          <div className="wgs-dialog">
            <div className="wgs-dialog-heading">
              <div>
                <span className="wgs-eyebrow">
                  EVIDENCE PREVIEW
                </span>
                <h3>Submit completed work</h3>
              </div>
              <button
                type="button"
                className="wgs-icon-button"
                onClick={() => {
                  setCameraJob(null);
                  setCameraDay(null);
                  setPhotoFile(null);
                }}
              >
                ✕
              </button>
            </div>

            {previewUrl && (
              <img
                src={previewUrl}
                alt="Captured work evidence"
                className="wgs-evidence-preview"
              />
            )}

            <p className="wgs-muted">
              Job: <strong>{cameraJob.title}</strong>
              {cameraDay && <> · Workday: <strong>{formatWorkDate(cameraDay.work_date)}</strong></>}
            </p>

            <div className="wgs-actions">
              <button
                type="button"
                className="wgs-button wgs-button-secondary"
                disabled={busy}
                onClick={() => setPhotoFile(null)}
              >
                Retake
              </button>

              <button
                type="button"
                className="wgs-button wgs-button-primary"
                disabled={busy}
                onClick={() => void submitEvidence()}
              >
                {busy ? "Submitting..." : "Submit evidence"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedJob && (
        <div
          className="wgs-overlay"
          role="dialog"
          aria-modal="true"
        >
          <div className="wgs-dialog wgs-detail-dialog">
            <div className="wgs-dialog-heading">
              <div>
                <span className="wgs-eyebrow">
                  JOB DETAILS
                </span>
                <h3>{selectedJob.title}</h3>
              </div>
              <button
                type="button"
                className="wgs-icon-button"
                onClick={() => setSelectedJob(null)}
              >
                ✕
              </button>
            </div>

            <div className="wgs-detail-meta">
              <span className="wgs-category">
                {selectedJob.category}
              </span>
              <span
                className={`wgs-status wgs-status-${selectedJob.status}`}
              >
                {statusLabels[selectedJob.status]}
              </span>
            </div>

            <p className="wgs-detail-description">
              {selectedJob.description}
            </p>

            <div className="wgs-detail-grid">
              <div>
                <small>Assigned to</small>
                <strong>
                  {selectedJob.assigned_employee_name}
                </strong>
              </div>
              <div>
                <small>Due date</small>
                <strong>
                  {formatDate(selectedJob.due_at)}
                </strong>
              </div>
              <div>
                <small>Submitted</small>
                <strong>
                  {formatDate(selectedJob.submitted_at)}
                </strong>
              </div>
              <div>
                <small>Reviewed</small>
                <strong>
                  {formatDate(selectedJob.reviewed_at)}
                </strong>
              </div>
            </div>

            {selectedJob.schedule_type === "continuous" && (
              <section style={{ marginTop: 20 }}>
                <h4 className="wgs-section-title">Daily working-day submissions</h4>
                <p className="wgs-muted">Each scheduled day requires separate photo evidence and Admin approval. Sundays and company holidays are excluded.</p>
                {(selectedJob.daily_submissions || []).length === 0 ? (
                  <p className="wgs-muted">No scheduled workdays found. Refresh the jobs list.</p>
                ) : (
                  <div style={{ display: "grid", gap: 12 }}>
                    {selectedJob.daily_submissions.map((day) => {
                      const today = indiaToday();
                      const canSubmit = !isAdmin &&
                        selectedJob.status !== "approved" &&
                        ["assigned", "in_progress"].includes(selectedJob.status) &&
                        day.work_date.slice(0, 10) === today &&
                        ["pending", "rejected"].includes(day.status);
                      const isPastPending = day.status === "pending" && day.work_date.slice(0, 10) < today;
                      return (
                        <div key={day.id} className="wgs-evidence-card" style={{ padding: 14, display: "block" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                            <strong>{formatWorkDate(day.work_date)}</strong>
                            <span className={`wgs-status wgs-status-${day.status}`}>
                              {isPastPending ? "Missed" : dailyStatusLabels[day.status]}
                            </span>
                          </div>
                          {day.submitted_at && <p className="wgs-muted">Submitted: {formatDate(day.submitted_at)}</p>}
                          {day.reviewer_comment && <p className="wgs-rejection">Admin comment: {day.reviewer_comment}</p>}
                          {canSubmit && (
                            <button type="button" className="wgs-button wgs-button-primary" disabled={busy}
                              onClick={() => openDailyCamera(selectedJob, day)}>
                              ◎ {day.status === "rejected" ? "Retake today's photo" : "Capture today's photo"}
                            </button>
                          )}
                          {!isAdmin && day.status === "pending" && day.work_date.slice(0, 10) > today && (
                            <p className="wgs-muted">Photo capture opens on the scheduled date.</p>
                          )}
                          {!isAdmin && isPastPending && (
                            <p className="wgs-muted">The scheduled day has passed. Contact your Admin about missed work.</p>
                          )}
                           <div style={{ marginTop: 12 }}>
                             <strong style={{ fontSize: 13 }}>Photo evidence for this day</strong>
                             {historyLoading ? (
                               <p className="wgs-muted">Loading photos...</p>
                             ) : evidence.filter((item) => item.daily_submission_id === day.id).length === 0 ? (
                               <p className="wgs-muted">No photo submitted for this workday.</p>
                             ) : (
                               <div className="wgs-evidence-grid" style={{ marginTop: 8 }}>
                                 {evidence.filter((item) => item.daily_submission_id === day.id).map((item) => (
                                   <div className="wgs-evidence-card" key={item.id}>
                                     {photoUrls[item.id] ? (
                                       <a href={photoUrls[item.id]} target="_blank" rel="noreferrer">
                                         <img src={photoUrls[item.id]} alt={`Evidence for ${formatWorkDate(day.work_date)}`} />
                                       </a>
                                     ) : (
                                       <div className="wgs-image-placeholder">Photo unavailable</div>
                                     )}
                                     <small>Submitted: {formatDate(item.created_at)}</small>
                                   </div>
                                 ))}
                               </div>
                             )}
                           </div>
                          {isAdmin && day.status === "submitted" && (
                            <div style={{ marginTop: 12 }}>
                              <p className="wgs-muted">Review the photo evidence shown below before deciding.</p>
                              <textarea className="wgs-input wgs-textarea" maxLength={2000}
                                placeholder="Review comment (required for rejection)"
                                value={dailyReviewComments[day.id] || ""}
                                onChange={(event) => setDailyReviewComments((prev) => ({ ...prev, [day.id]: event.target.value }))} />
                              <div className="wgs-actions">
                                <button type="button" className="wgs-button wgs-button-danger" disabled={busy}
                                  onClick={() => void reviewDay(selectedJob, day, "rejected")}>Reject day</button>
                                <button type="button" className="wgs-button wgs-button-primary" disabled={busy}
                                  onClick={() => void reviewDay(selectedJob, day, "approved")}>Approve day</button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

             {selectedJob.schedule_type !== "continuous" && (
             <>
            <h4 className="wgs-section-title">
              Photo evidence
            </h4>

            {evidence.length === 0 ? (
              <p className="wgs-muted">
                No photo evidence submitted yet.
              </p>
            ) : (
              <div className="wgs-evidence-grid">
                {evidence.map((item) => (
                  <div
                    className="wgs-evidence-card"
                    key={item.id}
                  >
                    {photoUrls[item.id] ? (
                      <a
                        href={photoUrls[item.id]}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <img
                          src={photoUrls[item.id]}
                          alt="Submitted workplace evidence"
                        />
                      </a>
                    ) : (
                      <div className="wgs-image-placeholder">
                        Photo unavailable
                      </div>
                    )}

                    <small>
                      {formatDate(item.created_at)}
                    </small>
                  </div>
                ))}
              </div>
            )}

             </>
             )}

            <h4 className="wgs-section-title">
              Activity history
            </h4>

            <div className="wgs-timeline">
              {audit.map((item) => (
                <div
                  className="wgs-timeline-item"
                  key={item.id}
                >
                  <span className="wgs-timeline-dot" />
                  <div>
                    <strong>
                      {item.action.replaceAll("_", " ")}
                    </strong>
                    <p>
                      {item.actor_username} ·{" "}
                      {formatDate(item.created_at)}
                    </p>
                    {item.details &&
                      item.action !== "evidence_submitted" && (
                        <p>{item.details}</p>
                      )}
                  </div>
                </div>
              ))}
            </div>

            {isAdmin &&
              selectedJob.schedule_type !== "continuous" &&
              selectedJob.status === "pending_review" && (
                <div className="wgs-review-panel">
                  <h4>Admin verification</h4>
                  <p>
                    Review the submitted evidence before
                    approving or requesting corrections.
                  </p>

                  <textarea
                    className="wgs-input wgs-textarea"
                    placeholder="Review comments (required for rejection)"
                    value={reviewComment}
                    maxLength={2000}
                    onChange={(event) =>
                      setReviewComment(event.target.value)
                    }
                  />

                  <div className="wgs-actions">
                    <button
                      type="button"
                      className="wgs-button wgs-button-danger"
                      disabled={busy}
                      onClick={() =>
                        void reviewJob(selectedJob, "rejected")
                      }
                    >
                      Reject
                    </button>

                    <button
                      type="button"
                      className="wgs-button wgs-button-primary"
                      disabled={busy}
                      onClick={() =>
                        void reviewJob(selectedJob, "approved")
                      }
                    >
                      Approve job
                    </button>
                  </div>
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
