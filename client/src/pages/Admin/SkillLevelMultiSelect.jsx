import { useEffect, useRef, useState } from "react";

/**
 * Multi-select dropdown for skill levels (New … Advanced II), shown as removable chips.
 * `options` is [{ id, name }] in display order; `value` is an array of level ids.
 * Chips always follow the options order, not the order they were picked in.
 */
export default function SkillLevelMultiSelect({ options = [], value = [], onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const picked = new Set(value.map(String));
  const selected = options.filter((o) => picked.has(String(o.id)));

  const toggle = (id) => {
    const key = String(id);
    const next = new Set(picked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(options.filter((o) => next.has(String(o.id))).map((o) => String(o.id)));
  };

  return (
    <div className="enr-adm-multi" ref={rootRef}>
      {selected.length > 0 ? (
        <ul className="enr-adm-multi-chips">
          {selected.map((o) => (
            <li key={o.id} className="enr-adm-multi-chip">
              <span>{o.name}</span>
              <button type="button" aria-label={`Remove ${o.name}`} onClick={() => toggle(o.id)}>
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
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        {selected.length ? `${selected.length} selected` : "Select skill levels"}
        <span aria-hidden="true">▾</span>
      </button>

      {open ? (
        <div className="enr-adm-multi-menu" role="listbox" aria-multiselectable="true">
          <ul>
            {options.length === 0 ? (
              <li className="enr-adm-multi-empty">No skill levels found</li>
            ) : (
              options.map((o) => (
                <li key={o.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.has(String(o.id))}
                      onChange={() => toggle(o.id)}
                    />
                    <span>{o.name}</span>
                  </label>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
