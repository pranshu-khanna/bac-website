import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import ThemeToggle from "../../components/ThemeToggle/ThemeToggle";
import NotificationFeed from "../../components/NotificationFeed/NotificationFeed";
import { isEnrichmentAdmin } from "./adminAccess";
import {
  dashboardYearOptions,
  fetchEnrichmentAccess,
  fetchEnrichmentDashboard,
  fetchEnrollmentsByMonth,
  fetchNavCounts,
  fetchPaymentsByMonth,
} from "./enrichmentAdminApi";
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

function chartScale(maxValue) {
  const raw = Math.max(0, Number(maxValue) || 0);
  const rough = Math.max(raw, 1) / 5;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  const nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  const step = Math.max(1, nice * magnitude);
  const top = Math.max(step * 4, Math.ceil(Math.max(raw, 1) / step) * step);
  const ticks = [];
  for (let value = top; value >= 0; value -= step) ticks.push(value);
  return { top, ticks };
}

function formatChartValue(value, currency) {
  const n = Number(value) || 0;
  if (!currency) return String(n);
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  });
}

function MonthlyStackedChart({
  data,
  ariaLabel = "Monthly stacked bar chart",
  showScale = false,
  currency = false,
  hoverBreakdown = false,
}) {
  const [hover, setHover] = useState(null);
  if (!data) return null;
  const { categories, months, series } = data;
  const totals = months.map((_, i) =>
    categories.reduce((sum, c) => sum + (series[c.id]?.[i] || 0), 0),
  );
  const scale = showScale ? chartScale(Math.max(...totals, 0)) : null;
  const max = scale ? scale.top : Math.max(...totals, 1);

  const bars = months.map((month, i) => {
    const total = totals[i];
    const height = showScale
      ? total > 0
        ? `${(total / max) * 100}%`
        : "0%"
      : `${(total / max) * 100}%`;
    return (
      <div
        key={month}
        className="enr-adm-chart-col"
        onMouseEnter={
          showScale
            ? () =>
                setHover({
                  month,
                  total,
                  index: i,
                  parts: categories.map((c) => ({
                    id: c.id,
                    label: c.label,
                    color: c.color,
                    value: series[c.id]?.[i] || 0,
                  })),
                })
            : undefined
        }
        onMouseLeave={showScale ? () => setHover(null) : undefined}
      >
        <div className={`enr-adm-chart-stack${total ? "" : " is-empty"}`} style={{ height }}>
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
                title={showScale ? undefined : `${month} · ${c.label}: ${v}`}
              />
            );
          })}
        </div>
        {showScale ? null : <span className="enr-adm-chart-label">{month}</span>}
      </div>
    );
  });

  const plot = showScale ? (
    <div className="enr-adm-chart-scaled">
      <div className="enr-adm-chart-plot enr-adm-chart-plot--scaled" role="group" aria-label={ariaLabel}>
        {scale.ticks.map((tick) => (
          <span
            key={`grid-${tick}`}
            className="enr-adm-chart-gridline"
            style={{ bottom: `${(tick / max) * 100}%` }}
          />
        ))}
        {bars}
        {hover ? (
          <div
            className={`enr-adm-chart-tip${hoverBreakdown ? " enr-adm-chart-tip--breakdown" : ""}`}
            style={{ left: `${((hover.index + 0.5) / months.length) * 100}%` }}
            role="status"
          >
            <strong>{formatChartValue(hover.total, currency)}</strong>
            <span>{hover.month}</span>
            {hoverBreakdown ? (
              <ul>
                {hover.parts.map((part) => (
                  <li key={part.id}>
                    <i style={{ background: part.color }} />
                    <em>{part.label}</em>
                    <b>{formatChartValue(part.value, currency)}</b>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="enr-adm-chart-months" aria-hidden="true">
        {months.map((month) => (
          <span key={month} className="enr-adm-chart-label">
            {month}
          </span>
        ))}
      </div>
    </div>
  ) : (
    <div className="enr-adm-chart-plot" role="img" aria-label={ariaLabel}>
      {bars}
    </div>
  );

  return (
    <div className="enr-adm-chart">
      {showScale ? (
        <div className="enr-adm-chart-frame">
          <div
            className={`enr-adm-chart-yaxis${currency ? " enr-adm-chart-yaxis--currency" : ""}`}
            aria-hidden="true"
          >
            {scale.ticks.map((tick) => (
              <span key={tick}>{formatChartValue(tick, currency)}</span>
            ))}
          </div>
          {plot}
        </div>
      ) : (
        plot
      )}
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
  const currentYear = new Date().getFullYear();
  const chartYears = dashboardYearOptions(currentYear);
  const [enrollmentsYear, setEnrollmentsYear] = useState(currentYear);
  const [paymentsYear, setPaymentsYear] = useState(currentYear);
  const [nav, setNav] = useState(coachMode ? "all" : "dashboard");
  const [editId, setEditId] = useState(null);
  const [archiveId, setArchiveId] = useState(null);
  const [listRevision, setListRevision] = useState(0);
  const [createType, setCreateType] = useState("afterschool");
  const dashboardReady = Boolean(data);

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
    setEnrollmentsYear(currentYear);
    setPaymentsYear(currentYear);
    fetchEnrichmentDashboard(currentYear)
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
  }, [nav, currentYear]);

  useEffect(() => {
    if (nav !== "dashboard" || !dashboardReady) return undefined;
    let cancelled = false;
    fetchEnrollmentsByMonth(enrollmentsYear)
      .then((enrollments) => {
        if (!cancelled) setData((prev) => (prev ? { ...prev, enrollments } : prev));
      })
      .catch(() => {
        if (!cancelled) setError("Could not load enrollments for that year.");
      });
    return () => {
      cancelled = true;
    };
  }, [nav, enrollmentsYear, dashboardReady]);

  useEffect(() => {
    if (nav !== "dashboard" || !dashboardReady) return undefined;
    let cancelled = false;
    fetchPaymentsByMonth(paymentsYear)
      .then((payments) => {
        if (!cancelled) setData((prev) => (prev ? { ...prev, payments } : prev));
      })
      .catch(() => {
        if (!cancelled) setError("Could not load payments for that year.");
      });
    return () => {
      cancelled = true;
    };
  }, [nav, paymentsYear, dashboardReady]);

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

              <section className="enr-adm-dash-grid">
                <article className="enr-adm-card enr-adm-card--chart enr-adm-dash-enrollments">
                  <header className="enr-adm-card-head">
                    <h2>Enrollments by Month</h2>
                    <div className="enr-adm-card-head-actions">
                      <select
                        className="enr-adm-year-select"
                        aria-label="Enrollments year"
                        value={enrollmentsYear}
                        onChange={(e) => setEnrollmentsYear(Number(e.target.value))}
                      >
                        {chartYears.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="enr-adm-btn-ghost"
                        onClick={() =>
                          enrichmentLogger.track("dashboard_download_enrollments")
                        }
                      >
                        Download Report
                      </button>
                    </div>
                  </header>
                  <MonthlyStackedChart
                    data={data.enrollments}
                    ariaLabel="Enrollments by month stacked bar chart"
                    showScale
                    hoverBreakdown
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

                <article className="enr-adm-card enr-adm-card--chart enr-adm-dash-payments">
                  <header className="enr-adm-card-head">
                    <h2>Payments by Month</h2>
                    <div className="enr-adm-card-head-actions">
                      <select
                        className="enr-adm-year-select"
                        aria-label="Payments year"
                        value={paymentsYear}
                        onChange={(e) => setPaymentsYear(Number(e.target.value))}
                      >
                        {chartYears.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="enr-adm-btn-ghost"
                        onClick={() =>
                          enrichmentLogger.track("dashboard_download_payments")
                        }
                      >
                        Download Report
                      </button>
                    </div>
                  </header>
                  <MonthlyStackedChart
                    data={data.payments}
                    ariaLabel="Payments by month stacked bar chart"
                    showScale
                    currency
                    hoverBreakdown
                  />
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
