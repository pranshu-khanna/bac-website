import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import ThemeToggle from "../../components/ThemeToggle/ThemeToggle";
import NotificationFeed from "../../components/NotificationFeed/NotificationFeed";
import { isEnrichmentAdmin } from "./adminAccess";
import { fetchEnrichmentAccess, fetchEnrichmentDashboard, fetchNavCounts } from "./enrichmentAdminApi";
import AdminEnrichmentAll from "./AdminEnrichmentAll";
import AdminEnrichmentArchived from "./AdminEnrichmentArchived";
import AdminEnrichmentArchiveModal from "./AdminEnrichmentArchiveModal";
import AdminEnrichmentForm from "./AdminEnrichmentForm";
import AdminEnrichmentInstructors from "./AdminEnrichmentInstructors";
import AdminEnrichmentLocations from "./AdminEnrichmentLocations";
import AdminEnrichmentSettings from "./AdminEnrichmentSettings";
import { enrichmentLogger } from "./enrichmentLogger";
import "./AdminEnrichment.scss";

const LIST_NAV = new Set(["all"]);

const CREATE_TYPES = [
  { id: "afterschool", label: "Afterschool" },
  { id: "camp", label: "Camp" },
  { id: "club", label: "Club" },
  { id: "online", label: "Online" },
  { id: "rising_star", label: "Rising Star" },
  { id: "special", label: "Special" },
  { id: "team", label: "Team" },
];

const MARK_COLORS = {
  afterschool: "#2bb673",
  club: "#3b82f6",
  online: "#7dd3fc",
  camp: "#f59e0b",
  rising_star: "#a855f7",
  special: "#ef4444",
  team: "#0ea5e9",
};

function StatIcon({ name }) {
  if (name === "grid") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="8" height="8" rx="1.5" fill="currentColor" />
        <rect x="13" y="3" width="8" height="8" rx="1.5" fill="currentColor" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" fill="currentColor" />
      </svg>
    );
  }
  if (name === "user") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8" r="4" fill="currentColor" />
        <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="currentColor" />
      </svg>
    );
  }
  if (name === "users") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3.2" fill="currentColor" />
        <circle cx="16.5" cy="9" r="2.6" fill="currentColor" opacity="0.7" />
        <path d="M2.5 19c1.2-3.2 3.6-5 6.5-5s5.3 1.8 6.5 5" fill="currentColor" />
        <path d="M14 19c.6-2 2-3.2 4-3.2 1.6 0 2.9.8 3.8 2.2" fill="currentColor" opacity="0.7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M5 6h14v3H5V6zm0 5h14v9H5v-9zm2 2v5h10v-5H7z"
      />
    </svg>
  );
}

function AttentionIcon({ severity }) {
  if (severity === "danger") {
    return (
      <span className="enr-adm-attn-icon enr-adm-attn-icon--danger" aria-hidden="true">
        !
      </span>
    );
  }
  if (severity === "warn") {
    return (
      <span className="enr-adm-attn-icon enr-adm-attn-icon--warn" aria-hidden="true">
        ✎
      </span>
    );
  }
  return (
    <span className="enr-adm-attn-icon enr-adm-attn-icon--info" aria-hidden="true">
      ▢
    </span>
  );
}

function MonthlyStackedChart({ data, ariaLabel = "Monthly stacked bar chart" }) {
  if (!data) return null;
  const { categories, months, series } = data;
  const totals = months.map((_, i) =>
    categories.reduce((sum, c) => sum + (series[c.id]?.[i] || 0), 0),
  );
  const max = Math.max(...totals, 1);

  return (
    <div className="enr-adm-chart">
      <div className="enr-adm-chart-plot" role="img" aria-label={ariaLabel}>
        {months.map((month, i) => {
          const total = totals[i];
          return (
            <div key={month} className="enr-adm-chart-col">
              <div className="enr-adm-chart-stack" style={{ height: `${(total / max) * 100}%` }}>
                {categories.map((c) => {
                  const v = series[c.id]?.[i] || 0;
                  if (!v) return null;
                  return (
                    <div
                      key={c.id}
                      className="enr-adm-chart-seg"
                      style={{
                        flexGrow: v,
                        background: c.color,
                      }}
                      title={`${month} · ${c.label}: ${v}`}
                    />
                  );
                })}
              </div>
              <span className="enr-adm-chart-label">{month}</span>
            </div>
          );
        })}
      </div>
      <ul className="enr-adm-chart-legend">
        {categories.map((c) => (
          <li key={c.id}>
            <span className="enr-adm-dot" style={{ background: c.color }} />
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function StartDatesCalendar({ data }) {
  if (!data) return null;
  const [year, month] = data.yearMonth.split("-").map(Number);
  const first = new Date(year, month - 1, 1);
  const startPad = first.getDay(); // 0=Sun
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  const today = 20; // mock highlight matching design (Oct 20, 2026)

  return (
    <div className="enr-adm-cal">
      <div className="enr-adm-cal-weekdays">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={`${d}-${i}`}>{d}</span>
        ))}
      </div>
      <div className="enr-adm-cal-grid">
        {cells.map((day, i) => {
          if (day == null) return <span key={`e-${i}`} className="enr-adm-cal-empty" />;
          const marks = data.marks[day] || [];
          return (
            <button
              type="button"
              key={day}
              className={`enr-adm-cal-day${day === today ? " is-today" : ""}`}
            >
              <span>{day}</span>
              {marks.length ? (
                <span className="enr-adm-cal-dots">
                  {marks.map((m) => (
                    <i key={m} style={{ background: MARK_COLORS[m] || "#94a3b8" }} />
                  ))}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function initials(user) {
  const name = String(user?.name || "").trim();
  if (name) {
    const parts = name.split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "AD";
  }
  return String(user?.email || "AD").slice(0, 2).toUpperCase();
}

function shortName(user) {
  const name = String(user?.name || "").trim();
  if (!name) return user?.email || "Administrator";
  const parts = name.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

export default function AdminEnrichment() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const userMenuRef = useRef(null);

  // Close the user menu on an outside click or Escape.
  useEffect(() => {
    if (!userMenuOpen) return undefined;
    const onDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);
  // Coaches (non-admins matched to a coach record) only see and edit the programs they are assigned to:
  // no dashboard, no create, archive, instructors, locations or settings. The API enforces this too.
  const coachMode = !isEnrichmentAdmin(user);
  const [data, setData] = useState(null);
  const [navCounts, setNavCounts] = useState(null);
  const [error, setError] = useState(null);
  const [nav, setNav] = useState(coachMode ? "all" : "dashboard");
  const [editId, setEditId] = useState(null);
  const [archiveId, setArchiveId] = useState(null);
  const [listRevision, setListRevision] = useState(0);
  const [createType, setCreateType] = useState("afterschool");

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    // Ends the server session and clears the stored login; local sign-out proceeds even if the API call fails.
    await logout();
    navigate("/", { replace: true });
  };

  const openEdit = (id, type = "afterschool") => {
    setEditId(id);
    setCreateType(type || "afterschool");
    setNav("edit");
  };
  const openCreate = (type = "afterschool", source = "nav") => {
    enrichmentLogger.track(
      source === "list" ? "list_create" : `nav_create_${type}`,
      { type, source },
    );
    setEditId(null);
    setCreateType(type);
    setNav("create");
  };
  const openArchive = (id, source = "dialog") => {
    enrichmentLogger.track(source === "list" ? "list_archive" : "archive_open", {
      enrichmentId: id,
      source,
    });
    setArchiveId(id);
  };
  const openEditLogged = (id, type = "afterschool") => {
    enrichmentLogger.track("list_edit", { enrichmentId: id, type });
    openEdit(id, type);
  };

  useEffect(() => {
    let cancelled = false;
    fetchNavCounts()
      .then((counts) => {
        if (!cancelled) setNavCounts(counts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (nav !== "dashboard") return undefined;
    let cancelled = false;
    fetchEnrichmentDashboard()
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
          setNavCounts(payload.navCounts);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load enrichment admin dashboard.");
      });
    return () => {
      cancelled = true;
    };
  }, [nav]);

  const subtitle = useMemo(() => {
    const d = new Date(2026, 9, 20);
    const day = d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `${day} · Fall term overview`;
  }, []);

  const counts = navCounts || data?.navCounts;

  return (
    <div className="enr-adm">
      <aside className="enr-adm-sidebar">
        <Link to="/admin" className="enr-adm-brand">
          <span className="enr-adm-brand-mark" aria-hidden="true">
            ♘
          </span>
          <span>
            <strong>BayAreaChess</strong>
            <small>ENRICHMENT ADMIN</small>
          </span>
        </Link>

        <nav className="enr-adm-nav" aria-label="Enrichment admin">
          {!coachMode ? (
            <>
              <p className="enr-adm-nav-group">Overview</p>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "dashboard" ? " is-active" : ""}`}
                onClick={() => setNav("dashboard")}
              >
                <span className="enr-adm-nav-ico" aria-hidden="true">▣</span>
                Dashboard
              </button>
            </>
          ) : null}

          <p className="enr-adm-nav-group">{coachMode ? "My programs" : "Enrichments"}</p>
          <button
            type="button"
            className={`enr-adm-nav-item${nav === "all" ? " is-active" : ""}`}
            onClick={() => setNav("all")}
          >
            <span>{coachMode ? "My Programs" : "All Enrichments"}</span>
            {counts?.all != null ? (
              <span className="enr-adm-badge">{counts.all}</span>
            ) : null}
          </button>

          {coachMode ? (
            <>
              <p className="enr-adm-nav-group">Manage</p>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "locations" ? " is-active" : ""}`}
                onClick={() => setNav("locations")}
              >
                Locations
              </button>
            </>
          ) : (
            <>
              <p className="enr-adm-nav-group">Create</p>
              {CREATE_TYPES.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={`enr-adm-nav-item${
                    (nav === "create" || nav === "edit") && createType === t.id
                      ? " is-active is-create"
                      : ""
                  }`}
                  onClick={() => openCreate(t.id)}
                >
                  <span>+ {t.label}</span>
                </button>
              ))}

              <p className="enr-adm-nav-group">Manage</p>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "archived" ? " is-active" : ""}`}
                onClick={() => setNav("archived")}
              >
                <span>Archived</span>
                {counts?.archived != null ? (
                  <span className="enr-adm-badge">{counts.archived}</span>
                ) : null}
              </button>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "instructors" ? " is-active" : ""}`}
                onClick={() => setNav("instructors")}
              >
                Instructors
              </button>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "locations" ? " is-active" : ""}`}
                onClick={() => setNav("locations")}
              >
                Locations
              </button>

              <p className="enr-adm-nav-group">Site Settings</p>
              <button
                type="button"
                className={`enr-adm-nav-item${nav === "settings" ? " is-active" : ""}`}
                onClick={() => setNav("settings")}
              >
                Settings
              </button>
            </>
          )}
        </nav>

        <button type="button" className="enr-adm-help">
          <span aria-hidden="true">?</span>
          Help and Support
        </button>
      </aside>

      <div className="enr-adm-main">
        <header className="enr-adm-top">
          <label className="enr-adm-search">
            <span className="enr-adm-search-ico" aria-hidden="true">
              ⌕
            </span>
            <input type="search" placeholder="Search enrichments, students..." />
          </label>
          <div className="enr-adm-top-actions">
            <ThemeToggle className="enr-adm-icon-btn enr-adm-theme-toggle" />
            <NotificationFeed
              buttonClassName="enr-adm-icon-btn"
              open={notifOpen}
              onOpenChange={(next) => {
                setNotifOpen(next);
                if (next) setUserMenuOpen(false);
              }}
            />
            <div className="enr-adm-user-wrap" ref={userMenuRef}>
              <button
                type="button"
                className="enr-adm-user"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => {
                  setUserMenuOpen((open) => !open);
                  setNotifOpen(false);
                }}
              >
                <span className="enr-adm-avatar">{initials(user)}</span>
                <span className="enr-adm-user-text">
                  <strong>{shortName(user)}</strong>
                  <small>{coachMode ? "Coach" : "Administrator"}</small>
                </span>
                <span className="enr-adm-user-caret" aria-hidden="true">▾</span>
              </button>
              {userMenuOpen ? (
                <div className="enr-adm-user-menu" role="menu">
                  <div className="enr-adm-user-menu-head">
                    <strong>{user?.name || user?.email}</strong>
                    {user?.name && user?.email ? <small>{user.email}</small> : null}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="enr-adm-user-menu-item"
                    onClick={signOut}
                    disabled={signingOut}
                  >
                    {signingOut ? "Signing out…" : "Sign out"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <div className="enr-adm-body">
          {error && nav === "dashboard" ? <p className="enr-adm-error">{error}</p> : null}
          {nav === "dashboard" && !data && !error ? (
            <p className="enr-adm-loading">Loading dashboard…</p>
          ) : null}

          {data && nav === "dashboard" ? (
            <>
              <div className="enr-adm-page-head">
                <div>
                  <h1>Dashboard</h1>
                  <p>{subtitle}</p>
                </div>
              </div>

              <section className="enr-adm-stats" aria-label="Summary statistics">
                {data.stats.map((stat) => (
                  <article key={stat.id} className={`enr-adm-stat enr-adm-stat--${stat.id}`}>
                    <div className="enr-adm-stat-top">
                      <div>
                        <p className="enr-adm-stat-label">{stat.label}</p>
                        <p className="enr-adm-stat-value">{stat.value}</p>
                      </div>
                      <span className="enr-adm-stat-icon">
                        <StatIcon name={stat.icon} />
                      </span>
                    </div>
                    <p
                      className={`enr-adm-stat-trend ${
                        stat.trend.dir === "down" ? "is-down" : "is-up"
                      }`}
                    >
                      <span>
                        {stat.trend.dir === "down" ? "↘" : "↗"} {stat.trend.pct}
                      </span>{" "}
                      {stat.trend.note}
                    </p>
                  </article>
                ))}
              </section>

              <section className="enr-adm-mid">
                <article className="enr-adm-card enr-adm-card--chart">
                  <header className="enr-adm-card-head">
                    <h2>Enrollments by Month</h2>
                    <button
                      type="button"
                      className="enr-adm-btn-ghost"
                      onClick={() =>
                        enrichmentLogger.track("dashboard_download_enrollments")
                      }
                    >
                      Download Report
                    </button>
                  </header>
                  <MonthlyStackedChart
                    data={data.enrollments}
                    ariaLabel="Enrollments by month stacked bar chart"
                  />
                </article>

                <article className="enr-adm-card enr-adm-card--cal">
                  <header className="enr-adm-card-head">
                    <h2>Start Dates</h2>
                    <button
                      type="button"
                      className="enr-adm-btn-ghost"
                      onClick={() => openCreate("afterschool")}
                    >
                      + Create New
                    </button>
                  </header>
                  <div className="enr-adm-cal-month">
                    <strong>{data.startDates.label}</strong>
                    <select aria-label="Calendar month" defaultValue={data.startDates.yearMonth}>
                      <option value="2026-10">October 2026</option>
                    </select>
                  </div>
                  <StartDatesCalendar data={data.startDates} />
                </article>
              </section>

              <section className="enr-adm-bottom">
                <article className="enr-adm-card enr-adm-card--chart">
                  <header className="enr-adm-card-head">
                    <h2>Payments by Month</h2>
                    <button
                      type="button"
                      className="enr-adm-btn-ghost"
                      onClick={() =>
                        enrichmentLogger.track("dashboard_download_payments")
                      }
                    >
                      Download Report
                    </button>
                  </header>
                  <MonthlyStackedChart
                    data={data.payments}
                    ariaLabel="Payments by month stacked bar chart"
                  />
                </article>

                <article className="enr-adm-card enr-adm-attention">
                  <header className="enr-adm-card-head">
                    <h2>Needs Attention</h2>
                    <button type="button" className="enr-adm-icon-btn" aria-label="More">
                      ···
                    </button>
                  </header>
                  <ul>
                    {data.attention.map((item) => (
                      <li key={item.id} className={`enr-adm-attn enr-adm-attn--${item.severity}`}>
                        <AttentionIcon severity={item.severity} />
                        <div>
                          <strong>{item.title}</strong>
                          <p>
                            {item.body}
                            {item.actionLabel ? (
                              <>
                                {" "}
                                <button type="button" className="enr-adm-inline-action">
                                  {item.actionLabel}
                                </button>
                              </>
                            ) : null}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              </section>
            </>
          ) : null}

          {LIST_NAV.has(nav) ? (
            <AdminEnrichmentAll
              initialType="all"
              navCounts={counts}
              refreshKey={listRevision}
              onEdit={openEditLogged}
              onArchive={(id) => openArchive(id, "list")}
              onCreate={coachMode ? undefined : (type) => openCreate(type, "list")}
              coachMode={coachMode}
              onExport={() => enrichmentLogger.track("list_export")}
            />
          ) : null}

          {!coachMode && nav === "archived" ? (
            <AdminEnrichmentArchived
              onEdit={openEdit}
              refreshKey={listRevision}
              onDeleted={() => {
                setListRevision((n) => n + 1);
                fetchNavCounts()
                  .then((next) => setNavCounts(next))
                  .catch(() => {});
              }}
            />
          ) : null}

          {!coachMode && nav === "create" ? (
            <AdminEnrichmentForm
              key={createType}
              mode="create"
              initialType={createType}
              onCancel={() => setNav("all")}
              onSaved={() => setNav("all")}
              onAddLocation={() => setNav("locations")}
            />
          ) : null}

          {nav === "edit" ? (
            <AdminEnrichmentForm
              key={`edit-${editId}`}
              mode="edit"
              enrichmentId={editId}
              initialType={createType}
              onCancel={() => setNav("all")}
              onSaved={() => setNav("all")}
              onAddLocation={() => setNav("locations")}
              onArchivedRequest={openArchive}
              coachMode={coachMode}
            />
          ) : null}

          {!coachMode && nav === "instructors" ? <AdminEnrichmentInstructors /> : null}

          {nav === "locations" ? <AdminEnrichmentLocations /> : null}

          {!coachMode && nav === "settings" ? <AdminEnrichmentSettings /> : null}

          {!LIST_NAV.has(nav) &&
          nav !== "dashboard" &&
          nav !== "archived" &&
          nav !== "create" &&
          nav !== "edit" &&
          nav !== "instructors" &&
          nav !== "locations" &&
          nav !== "settings" ? (
            <div className="enr-adm-stub-page">
              <h1>{nav.replace(/^\w/, (c) => c.toUpperCase())}</h1>
              <p>
                This section is stubbed. It will load live rows from the enrichment database next.
              </p>
              <button type="button" className="enr-adm-btn-ghost" onClick={() => setNav("dashboard")}>
                ← Back to Dashboard
              </button>
            </div>
          ) : null}
        </div>

        <footer className="enr-adm-footer">
          © 2026 BayAreaChess Enrichment · Admin Console
          {" · "}
          <NavLink to="/admin">Admin home</NavLink>
          {" · "}
          Built by{" "}
          <a href="https://studiva.org" target="_blank" rel="noreferrer">
            Studiva
          </a>
        </footer>
      </div>

      {archiveId != null ? (
        <AdminEnrichmentArchiveModal
          enrichmentId={archiveId}
          coachMode={coachMode}
          onClose={() => setArchiveId(null)}
          onArchived={() => {
            setArchiveId(null);
            setListRevision((n) => n + 1);
            fetchNavCounts()
              .then((counts) => setNavCounts(counts))
              .catch(() => {});
            if (coachMode) {
              setNav("all");
              // A coach's access depends on having at least one assigned program. If this was their last,
              // reload so the app re-reads their account and shows the right screen instead of errors.
              fetchEnrichmentAccess().catch(() => window.location.assign("/admin"));
            } else if (nav === "edit") {
              setNav("archived");
            }
          }}
        />
      ) : null}
    </div>
  );
}
