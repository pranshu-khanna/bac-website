import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Multi-select dropdown with selected-instructor chips.
 * Selection order matters: first = lead, second = second, and so on.
 */
export default function InstructorMultiSelect({ options = [], value = [], onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const byId = useMemo(() => {
    const m = new Map();
    options.forEach((o) => m.set(String(o.id), o.name));
    return m;
  }, [options]);

  const selected = value.map(String);
  const filtered = options.filter((o) =>
    o.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const toggle = (id) => {
    const key = String(id);
    onChange(selected.includes(key) ? selected.filter((v) => v !== key) : [...selected, key]);
  };

  return (
    <div className="enr-adm-multi" ref={rootRef}>
      {selected.length > 0 ? (
        <ul className="enr-adm-multi-chips">
          {selected.map((id, i) => (
            <li key={id} className="enr-adm-multi-chip">
              <span>
                {byId.get(id) || `Coach #${id}`}
                {i === 0 ? <em> (lead)</em> : null}
              </span>
              <button
                type="button"
                aria-label={`Remove ${byId.get(id) || id}`}
                onClick={() => toggle(id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <button
        type="button"
        className="enr-adm-multi-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {selected.length ? `${selected.length} selected` : "Select instructors"}
        <span aria-hidden="true">▾</span>
      </button>

      {open ? (
        <div className="enr-adm-multi-menu" role="listbox" aria-multiselectable="true">
          <input
            type="search"
            className="enr-adm-multi-search"
            placeholder="Search instructors"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul>
            {filtered.length === 0 ? (
              <li className="enr-adm-multi-empty">No instructors found</li>
            ) : (
              filtered.map((o) => {
                const checked = selected.includes(String(o.id));
                return (
                  <li key={o.id}>
                    <label>
                      <input type="checkbox" checked={checked} onChange={() => toggle(o.id)} />
                      <span>{o.name}</span>
                    </label>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
