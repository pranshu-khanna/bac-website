import { useEffect, useMemo, useRef, useState } from "react";
import api from "../../axios";

const KIND_TABS = [
  { id: "school_campus", label: "School campus" },
  { id: "camp_venue", label: "Camp venue" },
  { id: "club_venue", label: "Club venue" },
  { id: "office", label: "Office" },
];

/**
 * Location picker using the same catalog and name/city filter as the admin Locations page.
 */
export default function LocationSearch({
  locationId,
  locationLabel,
  onChange,
  onAddLocation,
  defaultKind = "school_campus",
}) {
  const [kind, setKind] = useState(defaultKind);
  const [campuses, setCampuses] = useState([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/enrichment/admin/locations", { params: { kind } })
      .then((res) => {
        if (!cancelled) setCampuses(res.data?.campuses || []);
      })
      .catch(() => {
        if (!cancelled) setCampuses([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return campuses;
    return campuses.filter((c) => {
      const hay = `${c.name} ${c.city || ""} ${c.school || ""} ${c.address || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [campuses, query]);

  const select = (campus) => {
    const label = [campus.name, campus.city].filter(Boolean).join(", ");
    onChange({
      locationId: campus.locationId,
      locationFull: label,
    });
    setQuery("");
    setOpen(false);
  };

  const noResults = open && !loading && filtered.length === 0;

  return (
    <div className="enr-adm-loc-search" ref={rootRef}>
      <div className="enr-adm-type-tabs enr-adm-loc-kinds" role="tablist" aria-label="Location type">
        {KIND_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={kind === tab.id}
            className={`enr-adm-type-tab${kind === tab.id ? " is-active" : ""}`}
            onClick={() => {
              setKind(tab.id);
              setOpen(true);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {locationId ? (
        <p className="enr-adm-loc-selected">
          <span>{locationLabel || `Location #${locationId}`}</span>
          <button
            type="button"
            onClick={() => onChange({ locationId: null, locationFull: "" })}
          >
            Clear
          </button>
        </p>
      ) : null}

      <input
        type="search"
        placeholder="Search by name or city"
        value={query}
        autoComplete="off"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />

      {open ? (
        <ul className="enr-adm-loc-results" role="listbox">
          {loading ? <li className="enr-adm-loc-empty">Searching…</li> : null}
          {!loading
            ? filtered.map((campus) => (
                <li key={campus.locationId || campus.id}>
                  <button type="button" onClick={() => select(campus)}>
                    <strong>{campus.name}</strong>
                    <span>{[campus.city, campus.address].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              ))
            : null}
          {noResults ? (
            <li className="enr-adm-loc-empty">
              <p>
                No locations match that search.
                {onAddLocation ? "" : " Ask an administrator to add it."}
              </p>
              {onAddLocation ? (
                <button type="button" className="enr-adm-btn-primary" onClick={onAddLocation}>
                  Add Location
                </button>
              ) : null}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
