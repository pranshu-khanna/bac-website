import { useEffect, useMemo, useState } from "react";
import { fetchEnrichmentsList } from "./enrichmentAdminApi";
import { ColGroup, ColResizer, useResizableColumns } from "./ResizableColumns";

const TYPE_TABS = [
  { id: "all", label: "All" },
  { id: "afterschool", label: "Afterschool" },
  { id: "camp", label: "Camp" },
  { id: "club", label: "Club" },
  { id: "online", label: "Online" },
  { id: "rising_star", label: "Rising Star" },
  { id: "special", label: "Special" },
  { id: "team", label: "Team" },
];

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

function statusLabel(status) {
  if (status === "full") return "Full";
  if (status === "draft") return "Draft";
  return "Published";
}

function formatPrice(cents) {
  return `$${Math.round(Number(cents || 0) / 100)}`;
}

function enrollPct(row) {
  if (!row.capacity) return 0;
  return Math.min(100, Math.round((row.enrolled / row.capacity) * 100));
}

/**
 * @param {{
 *   initialType?: string,
 *   navCounts?: object,
 *   onTypeChange?: (type: string) => void,
 * }} props
 */
export default function AdminEnrichmentAll({
  initialType = "all",
  navCounts,
  onTypeChange,
  onEdit,
  onArchive,
  onCreate,
  onExport,
  refreshKey = 0,
  coachMode = false,
}) {
  const [type, setType] = useState(initialType);
  const [status, setStatus] = useState("all");
  const [term, setTerm] = useState("all");
  const [sort, setSort] = useState("title");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState("table");
  const [selected, setSelected] = useState(() => new Set());
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const cols = useResizableColumns("all", [44, 320, 120, 200, 150, 90, 110, 150]);

  useEffect(() => {
    setType(initialType);
    setPage(1);
  }, [initialType]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchEnrichmentsList({ type, status, term, sort, q, page, pageSize: 8 })
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load enrichments.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [type, status, term, sort, q, page, refreshKey]);

  const counts = payload?.counts || navCounts || {};
  const rows = payload?.rows || [];
  const total = payload?.total ?? 0;
  const pageCount = payload?.pageCount ?? 1;
  const from = total === 0 ? 0 : (page - 1) * 8 + 1;
  const to = Math.min(page * 8, total);

  const allSelected = useMemo(
    () => rows.length > 0 && rows.every((r) => selected.has(r.id)),
    [rows, selected],
  );

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  };

  const toggleOne = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const changeType = (next) => {
    setType(next);
    setPage(1);
    onTypeChange?.(next);
  };

  const title = coachMode
    ? "My Programs"
    : type === "all"
      ? "All Enrichments"
      : TYPE_TABS.find((t) => t.id === type)?.label || "Enrichments";

  return (
    <div className="enr-adm-list">
      <div className="enr-adm-page-head">
        <div>
          <h1>{title}</h1>
          <p>
            {coachMode
              ? "The programs you are assigned to as a coach. Open one to edit its details."
              : "Manage every active and upcoming offering shown on the public website."}
          </p>
        </div>
        {coachMode ? null : (
          <div className="enr-adm-page-actions">
            <button
              type="button"
              className="enr-adm-btn-ghost enr-adm-btn-export"
              onClick={() => onExport?.()}
            >
              <span aria-hidden="true">⇩</span> Export
            </button>
            <button
              type="button"
              className="enr-adm-btn-primary"
              onClick={() => onCreate?.(type === "all" ? "afterschool" : type)}
            >
              + Create Enrichment
            </button>
          </div>
        )}
      </div>

      <div className="enr-adm-type-tabs" role="tablist" aria-label="Enrichment type">
        {TYPE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={type === tab.id}
            className={`enr-adm-type-tab${type === tab.id ? " is-active" : ""}`}
            onClick={() => changeType(tab.id)}
          >
            {tab.label}{" "}
            <span>{counts[tab.id] ?? "—"}</span>
          </button>
        ))}
      </div>

      <div className="enr-adm-list-toolbar">
        <label className="enr-adm-list-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            placeholder="Search by name, location, instructor..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">Status: All</option>
          <option value="published">Status: Published</option>
          <option value="full">Status: Full</option>
          <option value="draft">Status: Draft</option>
        </select>
        <select
          aria-label="Term"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">Term: All</option>
          <option value="Fall 2026">Term: Fall 2026</option>
          <option value="Winter 2026">Term: Winter 2026</option>
          <option value="Spring 2027">Term: Spring 2027</option>
        </select>
        <select
          aria-label="Sort"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="start">Sort: Start date</option>
          <option value="title">Sort: Name</option>
          <option value="price">Sort: Price</option>
        </select>
        <div className="enr-adm-view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={view === "table" ? "is-active" : ""}
            onClick={() => setView("table")}
          >
            Table
          </button>
          <button
            type="button"
            className={view === "cards" ? "is-active" : ""}
            onClick={() => setView("cards")}
          >
            Cards
          </button>
        </div>
      </div>

      {error ? <p className="enr-adm-error">{error}</p> : null}
      {loading && !payload ? <p className="enr-adm-loading">Loading enrichments…</p> : null}

      {payload && view === "table" ? (
        <div className="enr-adm-table-wrap" ref={cols.wrapRef}>
          <table className="enr-adm-table enr-adm-table--resizable" style={cols.tableStyle}>
            <ColGroup widths={cols.widths} />
            <thead>
              <tr>
                <th className="enr-adm-col-check">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all on page"
                  />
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
                  Schedule
                  <ColResizer cols={cols} index={3} label="Schedule" />
                </th>
                <th>
                  Enrolled
                  <ColResizer cols={cols} index={4} label="Enrolled" />
                </th>
                <th>
                  Price
                  <ColResizer cols={cols} index={5} label="Price" />
                </th>
                <th>
                  Status
                  <ColResizer cols={cols} index={6} label="Status" />
                </th>
                <th className="enr-adm-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const pct = enrollPct(row);
                const barTone =
                  row.status === "full" || pct >= 100
                    ? "full"
                    : pct >= 85
                      ? "hot"
                      : "ok";
                return (
                  <tr key={row.id}>
                    <td className="enr-adm-col-check">
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        onChange={() => toggleOne(row.id)}
                        aria-label={`Select ${row.title}`}
                      />
                    </td>
                    <td>
                      <div className="enr-adm-enr-cell">
                        <span className={`enr-adm-enr-thumb enr-adm-enr-thumb--${row.theme}`}>
                          <ChessPiece type={row.piece} />
                        </span>
                        <span>
                          <span className="enr-adm-enr-title">{row.title}</span>
                          <small>
                            {row.location}
                            {row.grades ? ` · ${row.grades}` : ""}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className={`enr-adm-type-pill enr-adm-type-pill--${row.type}`}>
                        {row.typeLabel}
                      </span>
                    </td>
                    <td>
                      <div className="enr-adm-sched">
                        <strong>{row.schedulePrimary}</strong>
                        <small>{row.scheduleSecondary}</small>
                      </div>
                    </td>
                    <td>
                      <div className="enr-adm-enroll">
                        <span>
                          {row.capacity > 0
                            ? `${row.enrolled}/${row.capacity}`
                            : row.enrolled}
                        </span>
                        {row.capacity > 0 ? (
                          <span className={`enr-adm-enroll-bar enr-adm-enroll-bar--${barTone}`}>
                            <i style={{ width: `${pct}%` }} />
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="enr-adm-price">{formatPrice(row.priceCents)}</td>
                    <td>
                      <span className={`enr-adm-status enr-adm-status--${row.status}`}>
                        <i />
                        {statusLabel(row.status)}
                      </span>
                    </td>
                    <td className="enr-adm-col-actions">
                      <button
                        type="button"
                        className="enr-adm-row-btn"
                        aria-label="Edit"
                        onClick={() => onEdit?.(row.id, row.type)}
                      >
                        ✎
                      </button>
                      <a
                        className="enr-adm-row-btn"
                        href={`/enrichment/${row.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`View ${row.title}`}
                      >
                        👁
                      </a>
                      <button
                        type="button"
                        className="enr-adm-row-btn"
                        aria-label="Archive"
                        onClick={() => onArchive?.(row.id)}
                      >
                        🗑
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {payload && view === "cards" ? (
        <div className="enr-adm-list-cards">
          {rows.map((row) => (
            <article key={row.id} className={`enr-adm-list-card enr-adm-list-card--${row.theme}`}>
              <div className="enr-adm-list-card-art">
                <ChessPiece type={row.piece} />
              </div>
              <div className="enr-adm-list-card-body">
                <span className={`enr-adm-type-pill enr-adm-type-pill--${row.type}`}>
                  {row.typeLabel}
                </span>
                <h3>{row.title}</h3>
                <p>
                  {row.location}
                  {row.grades ? ` · ${row.grades}` : ""}
                </p>
                <p>
                  {row.schedulePrimary} · {formatPrice(row.priceCents)}
                </p>
                <span className={`enr-adm-status enr-adm-status--${row.status}`}>
                  <i />
                  {statusLabel(row.status)}
                </span>
                <div className="enr-adm-list-card-actions">
                  <button
                    type="button"
                    className="enr-adm-row-btn"
                    aria-label="Edit"
                    onClick={() => onEdit?.(row.id, row.type)}
                  >
                    ✎
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {payload ? (
        <div className="enr-adm-list-footer">
          <p>
            Showing {from}–{to} of {total} enrichments
          </p>
          <div className="enr-adm-pager">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              ‹
            </button>
            {Array.from({ length: pageCount }, (_, i) => i + 1)
              .slice(0, 3)
              .map((n) => (
                <button
                  key={n}
                  type="button"
                  className={n === page ? "is-active" : ""}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
            <button
              type="button"
              disabled={page >= pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              aria-label="Next page"
            >
              ›
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
