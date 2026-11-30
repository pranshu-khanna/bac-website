import { useEffect, useState } from "react";
import { fetchInstructors, instructorProfilePath } from "./enrichmentAdminApi";
import AdminInstructorDrawer from "./AdminInstructorDrawer";
import { enrichmentLogger } from "./enrichmentLogger";
import { ColGroup, ColResizer, useResizableColumns } from "./ResizableColumns";

function initials(row) {
  if (row.firstName || row.lastName) {
    return `${(row.firstName || "")[0] || ""}${(row.lastName || "")[0] || ""}`.toUpperCase();
  }
  return String(row.displayName || "IN").slice(0, 2).toUpperCase();
}

function Avatar({ row, small = false }) {
  const size = small ? " enr-adm-inst-avatar--sm" : "";
  if (row.photoUrl) {
    return (
      <img
        className={`enr-adm-inst-avatar${size}`}
        src={row.photoUrl}
        alt={row.displayName}
        loading="lazy"
      />
    );
  }
  return (
    <span className={`enr-adm-inst-avatar${size} enr-adm-inst-avatar--${row.avatarTone}`}>
      {initials(row)}
    </span>
  );
}

function statusLabel(status) {
  if (status === "on_leave") return "On leave";
  if (status === "inactive") return "Inactive";
  return "Active";
}

function instructorSub(row) {
  return [row.title, row.email].filter(Boolean).join(" · ") || "Coach";
}

function ratingLabel(rating) {
  const n = Number(rating);
  if (rating == null || rating === "" || !Number.isFinite(n)) return "—";
  return `★ ${n.toFixed(1)}`;
}

export default function AdminEnrichmentInstructors() {
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("name");
  const [q, setQ] = useState("");
  const [view, setView] = useState("cards");
  const [payload, setPayload] = useState(null);
  const [drawer, setDrawer] = useState(null); // { mode, id }
  const [reloadKey, setReloadKey] = useState(0);
  const cols = useResizableColumns("instructors", [240, 110, 200, 100, 100, 100, 140]);

  useEffect(() => {
    let cancelled = false;
    fetchInstructors({ status, type, sort, q }).then((data) => {
      if (!cancelled) setPayload(data);
    });
    return () => {
      cancelled = true;
    };
  }, [status, type, sort, q, reloadKey]);

  const rows = payload?.rows || [];
  const stats = payload?.stats || { total: 0, active: 0, inactive: 0 };

  const openAdd = () => {
    enrichmentLogger.track("instructor_add");
    setDrawer({ mode: "add" });
  };

  const openEdit = (id) => {
    enrichmentLogger.track("instructor_edit", { instructorId: id });
    setDrawer({ mode: "edit", id });
  };

  return (
    <div className="enr-adm-instructors">
      <div className="enr-adm-page-head">
        <div>
          <h1>Instructors</h1>
          <p>
            Manage the coaches who teach Afterschool, Camp, Club, Online, Rising Star, Special,
            and Team offerings.
          </p>
        </div>
        <div className="enr-adm-page-actions">
          <button type="button" className="enr-adm-btn-ghost enr-adm-btn-export">
            <span aria-hidden="true">⇩</span> Export
          </button>
          <button type="button" className="enr-adm-btn-primary" onClick={openAdd}>
            + Add Instructor
          </button>
        </div>
      </div>

      <section className="enr-adm-inst-stats" aria-label="Instructor summary">
        <article className="enr-adm-inst-stat">
          <span className="enr-adm-inst-stat-ico enr-adm-inst-stat-ico--people" aria-hidden="true">
            👥
          </span>
          <div>
            <p>Total Instructors</p>
            <strong>{stats.total}</strong>
          </div>
        </article>
        <article className="enr-adm-inst-stat">
          <span className="enr-adm-inst-stat-ico enr-adm-inst-stat-ico--ok" aria-hidden="true">
            ✓
          </span>
          <div>
            <p>Active</p>
            <strong>{stats.active}</strong>
          </div>
        </article>
        <article className="enr-adm-inst-stat">
          <span className="enr-adm-inst-stat-ico enr-adm-inst-stat-ico--off" aria-hidden="true">
            ▢
          </span>
          <div>
            <p>Inactive</p>
            <strong>{stats.inactive}</strong>
          </div>
        </article>
      </section>

      <div className="enr-adm-list-toolbar">
        <label className="enr-adm-list-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            placeholder="Search by name or email..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">Status: All</option>
          <option value="active">Status: Active</option>
          <option value="on_leave">Status: On leave</option>
          <option value="inactive">Status: Inactive</option>
        </select>
        <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="all">Type: All</option>
          <option value="afterschool">Type: Afterschool</option>
          <option value="camp">Type: Camp</option>
          <option value="club">Type: Club</option>
          <option value="online">Type: Online</option>
          <option value="rising_star">Type: Rising Star</option>
          <option value="special">Type: Special</option>
          <option value="team">Type: Team</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="name">Sort: Name A–Z</option>
          <option value="rating">Sort: Rating</option>
          <option value="programs">Sort: Programs</option>
        </select>
        <div className="enr-adm-view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={view === "cards" ? "is-active" : ""}
            onClick={() => setView("cards")}
          >
            Cards
          </button>
          <button
            type="button"
            className={view === "table" ? "is-active" : ""}
            onClick={() => setView("table")}
          >
            Table
          </button>
        </div>
      </div>

      {view === "cards" ? (
        <div className="enr-adm-inst-grid">
          {rows.map((row) => (
            <article key={row.id} className="enr-adm-inst-card">
              <header className="enr-adm-inst-card-head">
                <Avatar row={row} />
                <div>
                  <strong>{row.displayName}</strong>
                  <small>{instructorSub(row)}</small>
                </div>
                <span className={`enr-adm-inst-status enr-adm-inst-status--${row.status}`}>
                  <i />
                  {statusLabel(row.status)}
                </span>
              </header>
              <div className="enr-adm-inst-tags">
                {row.teachTags.length ? (
                  row.teachTags.map((tag) => <span key={tag}>{tag}</span>)
                ) : (
                  <span className="enr-adm-inst-tag-empty">No program types yet</span>
                )}
              </div>
              <div className="enr-adm-inst-metrics">
                <div>
                  <strong>{row.programs}</strong>
                  <span>Programs</span>
                </div>
                <div>
                  <strong>{row.students}</strong>
                  <span>Students</span>
                </div>
                <div>
                  <strong>{ratingLabel(row.rating)}</strong>
                  <span>Rating</span>
                </div>
              </div>
              <footer className="enr-adm-inst-card-actions">
                <button
                  type="button"
                  className="enr-adm-btn-ghost"
                  onClick={() => openEdit(row.id)}
                >
                  ✎ Edit
                </button>
                {row.showPublic && row.status === "active" ? (
                  <a
                    className="enr-adm-btn-ghost enr-adm-btn-link"
                    href={instructorProfilePath(row)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      enrichmentLogger.track("instructor_view_profile", { instructorId: row.id })
                    }
                  >
                    👁 View profile
                  </a>
                ) : (
                  <button
                    type="button"
                    className="enr-adm-btn-ghost"
                    disabled
                    title="Turn on “Show on public website” (and keep the instructor active) to publish this profile."
                  >
                    👁 Not public
                  </button>
                )}
              </footer>
            </article>
          ))}

          <button type="button" className="enr-adm-inst-add-card" onClick={openAdd}>
            <span aria-hidden="true">+</span>
            <strong>Add new instructor</strong>
            <small>Create a profile and assign programs.</small>
          </button>
        </div>
      ) : (
        <div className="enr-adm-table-wrap" ref={cols.wrapRef}>
          <table className="enr-adm-table enr-adm-table--resizable" style={cols.tableStyle}>
            <ColGroup widths={cols.widths} />
            <thead>
              <tr>
                <th>
                  Instructor
                  <ColResizer cols={cols} index={0} label="Instructor" />
                </th>
                <th>
                  Status
                  <ColResizer cols={cols} index={1} label="Status" />
                </th>
                <th>
                  Can teach
                  <ColResizer cols={cols} index={2} label="Can teach" />
                </th>
                <th>
                  Programs
                  <ColResizer cols={cols} index={3} label="Programs" />
                </th>
                <th>
                  Students
                  <ColResizer cols={cols} index={4} label="Students" />
                </th>
                <th>
                  Rating
                  <ColResizer cols={cols} index={5} label="Rating" />
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="enr-adm-enr-cell">
                      <Avatar row={row} small />
                      <span>
                        <strong>{row.displayName}</strong>
                        <small>{instructorSub(row)}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className={`enr-adm-inst-status enr-adm-inst-status--${row.status}`}>
                      <i />
                      {statusLabel(row.status)}
                    </span>
                  </td>
                  <td>{row.teachTags.length ? row.teachTags.join(", ") : "—"}</td>
                  <td>{row.programs}</td>
                  <td>{row.students}</td>
                  <td>{ratingLabel(row.rating)}</td>
                  <td>
                    <button
                      type="button"
                      className="enr-adm-row-btn"
                      aria-label="Edit"
                      onClick={() => openEdit(row.id)}
                    >
                      ✎
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {drawer ? (
        <AdminInstructorDrawer
          mode={drawer.mode}
          instructorId={drawer.id}
          onClose={() => setDrawer(null)}
          onSaved={() => setReloadKey((k) => k + 1)}
        />
      ) : null}
    </div>
  );
}
