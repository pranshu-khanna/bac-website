import { useEffect, useState } from "react";
import {
  deleteArchivedEnrichment,
  fetchArchivedEnrichments,
  restoreArchivedEnrichment,
} from "./enrichmentAdminApi";
import { enrichmentLogger } from "./enrichmentLogger";
import BusyOverlay from "./BusyOverlay";
import { ColGroup, ColResizer, useResizableColumns } from "./ResizableColumns";

function ChessPiece({ type }) {
  const paths = {
    knight:
      "M8 20h12v-2H8v2zm2.5-4c.8-1.6 2-3 3.5-4l1-3.5L13 7l1.5-2.5L12 3 8.5 6.5 7 9l1.5 1L7 12.5 9 16h1.5z",
    queen: "M6 20h12v-2H6v2zm1-4h10l-1-8-2.5 4L12 6l-1.5 6L8 8l-1 8z",
    king: "M11 3h2v3h3v2h-3v3h-2V8H8V6h3V3zm-5 17h12v-2H6v2zm1-4h10l-.8-9H7.8L7 16z",
  };
  return (
    <svg className="enr-adm-list-piece" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d={paths[type] || paths.knight} />
    </svg>
  );
}

const TABS = [
  { id: "all", label: "All" },
  { id: "afterschool", label: "Afterschool" },
  { id: "camp", label: "Camp" },
  { id: "club", label: "Club" },
  { id: "online", label: "Online" },
  { id: "rising_star", label: "Rising Star" },
  { id: "special", label: "Special" },
  { id: "team", label: "Team" },
];

export default function AdminEnrichmentArchived({ onEdit, onDeleted, refreshKey = 0 }) {
  const [type, setType] = useState("all");
  const [year, setYear] = useState("all");
  const [sort, setSort] = useState("recent");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [listTick, setListTick] = useState(0);
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const cols = useResizableColumns("archived", [44, 360, 130, 150, 100, 240]);

  useEffect(() => {
    let cancelled = false;
    fetchArchivedEnrichments({ type, year, sort, q, page, pageSize: 7 })
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load archived enrichments.");
      });
    return () => {
      cancelled = true;
    };
  }, [type, year, sort, q, page, refreshKey, listTick]);

  const rows = payload?.rows || [];
  const total = payload?.total ?? 0;
  const pageCount = payload?.pageCount ?? 1;
  const counts = payload?.counts || {};
  const from = total === 0 ? 0 : (page - 1) * 7 + 1;
  const to = Math.min(page * 7, total);

  const restore = async (id) => {
    enrichmentLogger.track("archived_restore", { enrichmentId: id });
    await restoreArchivedEnrichment(id);
    setMessage(`Restored #${id} as a draft.`);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      enrichmentLogger.track("archived_delete", { enrichmentId: pendingDelete.id });
      await deleteArchivedEnrichment(pendingDelete.id);
      setMessage(`Deleted “${pendingDelete.title}”.`);
      setPendingDelete(null);
      if (rows.length === 1 && page > 1) setPage((p) => p - 1);
      else setListTick((n) => n + 1);
      onDeleted?.();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not delete this enrichment.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="enr-adm-list enr-adm-archived">
      <BusyOverlay show={deleting} label="Deleting…" />
      <div className="enr-adm-page-head">
        <div>
          <h1>Archived Enrichments</h1>
          <p>Past offerings that are no longer available to families.</p>
        </div>
        <button type="button" className="enr-adm-btn-ghost enr-adm-btn-export">
          <span aria-hidden="true">⇩</span> Export history
        </button>
      </div>

      <div className="enr-adm-info-banner">
        Archived enrichments are hidden from the public site. Use <strong>Restore</strong> to bring
        one back as a draft, or the edit icon to open it in the Create form.
      </div>

      {message ? <p className="enr-adm-toast">{message}</p> : null}
      {error ? <p className="enr-adm-error">{error}</p> : null}

      <div className="enr-adm-type-tabs" role="tablist" aria-label="Archived type">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`enr-adm-type-tab${type === tab.id ? " is-active" : ""}`}
            onClick={() => {
              setType(tab.id);
              setPage(1);
            }}
          >
            {tab.label} <span>{counts[tab.id] ?? "—"}</span>
          </button>
        ))}
      </div>

      <div className="enr-adm-list-toolbar">
        <label className="enr-adm-list-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            placeholder="Search archived enrichments..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label="Year"
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">Year: All</option>
          <option value="2026">Year: 2026</option>
          <option value="2025">Year: 2025</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="recent">Sort: Recently archived</option>
          <option value="title">Sort: Name</option>
        </select>
      </div>

      <div className="enr-adm-table-wrap" ref={cols.wrapRef}>
        <table className="enr-adm-table enr-adm-table--resizable" style={cols.tableStyle}>
          <ColGroup widths={cols.widths} />
          <thead>
            <tr>
              <th className="enr-adm-col-check">
                <input type="checkbox" aria-label="Select all" />
              </th>
              <th>
                Enrichment
                <ColResizer cols={cols} index={1} label="Enrichment" />
              </th>
              <th>
                Type
                <ColResizer cols={cols} index={2} label="Type" />
              </th>
              <th>
                Archived on
                <ColResizer cols={cols} index={3} label="Archived on" />
              </th>
              <th>
                Enrolled
                <ColResizer cols={cols} index={4} label="Enrolled" />
              </th>
              <th className="enr-adm-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6}>No archived enrichments.</td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="enr-adm-col-check">
                  <input type="checkbox" aria-label={`Select ${row.title}`} />
                </td>
                <td>
                  <div className="enr-adm-enr-cell">
                    <span className={`enr-adm-enr-thumb enr-adm-enr-thumb--${row.theme}`}>
                      <ChessPiece type={row.piece} />
                    </span>
                    <span>
                      <a
                        className="enr-adm-enr-link"
                        href={`/enrichment/${row.slug}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <strong>{row.title}</strong>
                      </a>
                      <small>{row.location}</small>
                    </span>
                  </div>
                </td>
                <td>
                  <span className={`enr-adm-type-pill enr-adm-type-pill--${row.type}`}>
                    {row.typeLabel}
                  </span>
                </td>
                <td>
                  <span className="enr-adm-archived-on">
                    <i /> {row.archivedOn}
                  </span>
                </td>
                <td>{row.enrolled}</td>
                <td className="enr-adm-col-actions enr-adm-archived-actions">
                  <button
                    type="button"
                    className="enr-adm-btn-ghost enr-adm-btn-restore"
                    onClick={() => restore(row.id)}
                  >
                    ↺ Restore
                  </button>
                  <button
                    type="button"
                    className="enr-adm-row-btn"
                    aria-label={`Edit ${row.title}`}
                    title="Edit"
                    onClick={() => {
                      enrichmentLogger.track("archived_edit", {
                        enrichmentId: row.id,
                        type: row.type,
                      });
                      onEdit?.(row.id, row.type);
                    }}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="enr-adm-row-btn enr-adm-row-btn--danger"
                    aria-label={`Delete ${row.title}`}
                    title="Delete"
                    onClick={() => {
                      setError(null);
                      setPendingDelete(row);
                    }}
                  >
                    🗑
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="enr-adm-list-footer">
        <p>
          Showing {from}–{to} of {total} archived
        </p>
        <div className="enr-adm-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ‹
          </button>
          {[1, 2, 3].filter((n) => n <= pageCount).map((n) => (
            <button
              key={n}
              type="button"
              className={n === page ? "is-active" : ""}
              onClick={() => setPage(n)}
            >
              {n}
            </button>
          ))}
          {pageCount > 4 ? <span className="enr-adm-pager-ellipsis">…</span> : null}
          {pageCount > 3 ? (
            <button
              type="button"
              className={page === pageCount ? "is-active" : ""}
              onClick={() => setPage(pageCount)}
            >
              {pageCount}
            </button>
          ) : null}
          <button
            type="button"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            ›
          </button>
        </div>
      </div>

      {pendingDelete ? (
        <div className="enr-adm-modal-backdrop" role="presentation" onClick={() => !deleting && setPendingDelete(null)}>
          <div
            className="enr-adm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="enr-adm-delete-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="enr-adm-delete-title">Delete “{pendingDelete.title}”?</h2>
            <p className="enr-adm-modal-lead">
              This permanently removes the archived program and its public page. This cannot be undone.
            </p>
            <div className="enr-adm-modal-actions">
              <button
                type="button"
                className="enr-adm-btn-ghost"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="enr-adm-btn-danger"
                onClick={confirmDelete}
                disabled={deleting}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
